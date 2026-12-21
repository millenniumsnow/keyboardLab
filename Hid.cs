// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace keyboardLab
{
    // USB IDs and controller dimensions come from ATK HUB. See Devices.md.
    // Match the vendor HID collection as well as the IDs before sending anything.
    internal sealed class AtkModel
    {
        internal const ushort Vendor = 0x373B;
        internal const ushort Fuzzy63 = 0x12A6;
        internal readonly string Name;
        internal readonly int W, A;
        internal readonly bool Experimental;
        readonly ushort[] products;

        AtkModel(string name, int columns, params ushort[] ids)
        {
            Name = name;
            W = columns + 2;
            A = columns * 2 + 1; // contiguous A, S, D
            products = ids;
            Experimental = ids[0] != Fuzzy63;
        }

        static readonly AtkModel[] Models = {
            new AtkModel("Fuzzy 63 V2", 15, Fuzzy63),
            new AtkModel("Fuzzy 60 V2", 14, 0x1267),
            new AtkModel("Velota 60 HE", 14, 0x125D),
            new AtkModel("Velota Nothing 68", 15, 0x12AD, 0x12AE),
            new AtkModel("Velota Halo 68", 15, 0x12FC, 0x12FD),
            new AtkModel("ATK60 RX", 14, 0x11C5, 0x11C6, 0x11C7, 0x11FC),
            new AtkModel("ATK68 RX", 15, 0x119A, 0x11C0, 0x11C1),
            new AtkModel("ATK68 V3", 15, 0x1112, 0x116B, 0x11E6),
            new AtkModel("RS 63", 14, 0x12B2, 0x1362),
            new AtkModel("RS 63 Air", 14, 0x126A, 0x126B),
            new AtkModel("ATK RS6 Air", 15, 0x11D0, 0x125B, 0x12CF, 0x1209, 0x125C, 0x1294),
            new AtkModel("EDGE 60HE Ultimate", 14, 0x10B0, 0x1082, 0x1114, 0x12EB, 0x10AF, 0x115F, 0x1160, 0x1161),
            new AtkModel("EDGE 63HE Ultimate", 14, 0x113B, 0x113C, 0x113D, 0x1168, 0x1169, 0x116A)
        };

        internal static AtkModel Find(ushort vendor, ushort product)
        {
            if (vendor != Vendor) return null;
            foreach (var model in Models)
                if (Array.IndexOf(model.products, product) >= 0) return model;
            return null;
        }

        internal bool Accepts(ushort page, ushort usage, int input, int output)
        {
            // Windows includes the leading report ID byte.
            return page == 0xFF60 && usage == 0x61 && input == output &&
                   (input == 385 || (Experimental && input == 33));
        }
    }

    // Only the two physical ranges W and A/S/D are requested. No calibration
    // command is sent. Do not merge into a single, undocumented long transfer.
    internal sealed class AtkSensor
    {
        readonly AtkModel model;
        readonly Func<byte[], byte[]> query;
        readonly byte[] tripW, tripAsd;
        static readonly byte[] Limits = { 2, 150, 36 };
        static readonly byte[] DeadZones = { 2, 150, 11 };
        static readonly byte[] Travel = { 2, 150, 16, 0, 0, 10 };
        static readonly byte[] Version = { 2, 150, 0 };

        internal AtkSensor(AtkModel model, Func<byte[], byte[]> query)
        {
            this.model = model;
            this.query = query;
            tripW = Range(28, model.W, 1);
            tripAsd = Range(28, model.A, 3);
        }

        static byte[] Range(byte function, int first, byte count)
        {
            return new byte[] { 2, 150, function, 0, 0, 0, checked((byte)first), count };
        }

        // Offsets are big-endian and exclude the Windows report ID.
        static int U16(byte[] data, int offset) { return data[offset + 1] * 256 + data[offset + 2]; }
        static double Mm(byte[] data, int offset) { return U16(data, offset) / 1000.0; }

        void CheckLayout(int first, params int[] expected)
        {
            // Read the factory layer, not a user's remapping or text input.
            var data = query(new byte[] { 30, 0, (byte)(first * 2), (byte)(expected.Length * 2) });
            for (int i = 0; i < expected.Length; i++)
                if (U16(data, 4 + 2 * i) != expected[i])
                    throw new IOException("默认 WASD 矩阵与当前适配不符，已停止读取。请检查设备版本。");
        }

        internal object GetConfig()
        {
            CheckLayout(model.W, 26);
            CheckLayout(model.A, 4, 22, 7);
            var data = query(Limits);
            double actMax = Mm(data, 3), actMin = Mm(data, 5), step = Mm(data, 7);
            double rtMax = Mm(data, 9), rtMin = Mm(data, 11), rtStep = Mm(data, 13);
            if (step <= 0 || step > 1 || rtStep <= 0 || rtStep > 1 ||
                actMax <= actMin || actMax < 1 || actMax > 6 || rtMax <= rtMin || rtMax > 6)
                throw new IOException("键盘返回的行程范围异常，请确认设备型号和固件。");

            data = query(DeadZones);
            double top = Mm(data, 3), bottom = Mm(data, 5);
            double travel = actMax;
            bool travelEstimated = true;
            // The extended switch travel table is available on v2 firmware.
            if (data.Length == 385 && (!model.Experimental || query(Version)[6] >= 2))
            {
                data = query(Travel);
                double maximum = 0;
                foreach (int index in new[] { model.W, model.A, model.A + 1, model.A + 2 })
                    maximum = Math.Max(maximum, Mm(data, 6 + index * 2));
                if (maximum >= 1 && maximum <= 6)
                {
                    travel = maximum;
                    travelEstimated = false;
                }
            }
            if (top + bottom >= travel)
                throw new IOException("键盘返回的死区超出行程范围，请检查固件。");

            // The transport reuses its receive buffer. Decode each response
            // before querying again, including when WASD settings differ.
            double apW = Mm(query(Range(13, model.W, 1)), 8);
            data = query(Range(13, model.A, 3));
            double apA = Mm(data, 8), apS = Mm(data, 10), apD = Mm(data, 12);
            Func<double, int, object> key = (actuation, index) => {
                int pos = 8 + 5 * index;
                bool on = data[pos + 1] != 0;
                double release = Mm(data, pos + 1), press = Mm(data, pos + 3);
                if (actuation < actMin || actuation > actMax || actuation == 0 ||
                    (on && (release < rtMin || release > rtMax || press < rtMin || press > rtMax)))
                    throw new IOException("WASD 触发参数越界，请在 ATK HUB 检查配置与固件版本。");
                return new { actuation, press, release, on };
            };
            data = query(Range(14, model.W, 1));
            var w = key(apW, 0);
            data = query(Range(14, model.A, 3));
            return new {
                name = model.Name, experimental = model.Experimental, wasd = true, travelEstimated,
                travel, step, actMin, rtMin, actMax, rtMax, rtStep, top, bottom,
                w, a = key(apA, 0), s = key(apS, 1), d = key(apD, 2)
            };
        }

        internal void ReadDepth(out int a, out int d, out int w, out int s)
        {
            // ADC (2), depth in micrometres (2), status (1) per key.
            w = U16(query(tripW), 10);
            var data = query(tripAsd);
            a = U16(data, 10);
            s = U16(data, 15);
            d = U16(data, 20);
            if (a > 6000 || d > 6000 || w > 6000 || s > 6000)
                throw new IOException("按键深度超出有效范围，请重新连接键盘。");
        }
    }

    /// <summary>One reader on a single worker thread. No keyboard configuration writes.</summary>
    public sealed class FuzzyHid : IKeyboard
    {
        const int TimeoutMs = 300;
        readonly FileStream stream;
        readonly byte[] request, response;
        readonly AtkSensor sensor;
        readonly object io = new object();
        bool closed;

        FuzzyHid(SafeFileHandle handle, AtkModel model, int size)
        {
            request = new byte[size];
            response = new byte[size];
            sensor = new AtkSensor(model, Query);
            // Async handle allows cancellation on disconnect or firmware timeout.
            // Buffer size 1 prevents FileStream from combining or splitting reports.
            stream = new FileStream(handle, FileAccess.ReadWrite, 1, true);
        }

        public static FuzzyHid Open()
        {
            bool found = false;
            var paths = new List<string>(DevicePaths());
            paths.Sort((x,y) => IsFuzzy63(y).CompareTo(IsFuzzy63(x)));
            foreach (string path in paths)
            {
                const string prefix = "#VID_373B&PID_";
                int p = path.IndexOf(prefix, StringComparison.OrdinalIgnoreCase);
                if (p < 0) continue;
                p += prefix.Length;
                ushort pid;
                if (p + 4 >= path.Length || (path[p+4] != '&' && path[p+4] != '#') ||
                    !ushort.TryParse(path.Substring(p,4), System.Globalization.NumberStyles.HexNumber,
                        System.Globalization.CultureInfo.InvariantCulture, out pid)) continue;
                var model = AtkModel.Find(AtkModel.Vendor, pid);
                if (model == null || (!model.Experimental && !IsFuzzy63(path))) continue;
                found = true;
                SafeFileHandle file = CreateFileW(path, 0xC0000000, 3, IntPtr.Zero, 3, 0x40000080, IntPtr.Zero);
                try
                {
                    int size;
                    if (file.IsInvalid || !IsSupported(file, model, pid, out size)) continue;
                    FuzzyHid reader = new FuzzyHid(file, model, size);
                    file = null;  // ownership transferred to FileStream
                    return reader;
                }
                finally { if (file != null) file.Dispose(); }
            }
            throw new IOException(found
                ? "无法打开键程接口。请确认固件版本，关闭 ATK HUB 的设备页面后重连。"
                : "未找到 ATK / Fuzzy 键盘。ROG 请手动选择型号。");
        }

        static bool IsFuzzy63(string path)
        {
            return path.IndexOf("#VID_373B&PID_12A6&MI_01", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        public void Dispose()
        {
            lock (io)
            {
                if (closed) return;
                closed = true;
                stream.Dispose();
            }
        }

        public object GetConfig()
        {
            lock (io) return sensor.GetConfig();
        }

        public void ReadDepth(out int a, out int d, out int w, out int s)
        {
            lock (io) sensor.ReadDepth(out a, out d, out w, out s);
        }

        byte[] Query(byte[] header)
        {
            if (closed) throw new ObjectDisposedException("FuzzyHid");
            Array.Clear(request, 0, 9);
            Buffer.BlockCopy(header, 0, request, 1, header.Length);
            long start = Stopwatch.GetTimestamp();
            WaitFor(stream.BeginWrite(request, 0, request.Length, null, null), start, true);
            for (int tries = 0; tries < 32; tries++)
            {
                int count = WaitFor(stream.BeginRead(response, 0, response.Length, null, null), start, false);
                if (count != response.Length) throw new IOException("键盘数据不完整，请检查 USB 连接。");
                // Discard unrelated reports, including ATK HUB profile notifications.
                if (response[0] != 0) continue;
                int i = 0;
                while (i < header.Length && response[i + 1] == header[i]) i++;
                if (i == header.Length) return response;
            }
            throw new IOException("没有收到匹配的键程数据，请关闭 ATK HUB 的设备页面后重试。");
        }

        int WaitFor(IAsyncResult result, long start, bool writing)
        {
            WaitHandle done = result.AsyncWaitHandle;
            int ms = TimeoutMs - (int)((Stopwatch.GetTimestamp() - start) * 1000 / Stopwatch.Frequency);
            if (!done.WaitOne(Math.Max(0, ms)))
            {
                // The OS may finish the pending I/O after this timeout. Leave its
                // wait handle attached until completion and never reuse these buffers.
                CancelIoEx(stream.SafeFileHandle, IntPtr.Zero);
                Dispose();
                throw new IOException("键盘响应超时，请检查 USB 连接并退出其他键程监测工具。");
            }
            using (done)
            {
                try
                {
                    if (!writing) return stream.EndRead(result);
                    stream.EndWrite(result);
                    return 0;
                }
                catch (IOException error)
                {
                    throw new IOException("键盘通信中断，请检查 USB 连接。", error);
                }
            }
        }

        static bool IsSupported(SafeFileHandle file, AtkModel model, ushort pid, out int size)
        {
            size = 0;
            HidAttributes attrs = new HidAttributes { Size = Marshal.SizeOf(typeof(HidAttributes)) };
            if (!HidD_GetAttributes(file, ref attrs) || attrs.Vendor != AtkModel.Vendor || attrs.Product != pid)
                return false;
            StringBuilder name = new StringBuilder(128);
            if (!HidD_GetProductString(file, name, 256) || name.ToString().Trim().Length == 0 ||
                (!model.Experimental && !model.Name.Equals(name.ToString().Trim(), StringComparison.OrdinalIgnoreCase)))
                return false;
            IntPtr data;
            if (!HidD_GetPreparsedData(file, out data)) return false;
            try
            {
                HidCaps caps;
                if (HidP_GetCaps(data, out caps) != 0x00110000 ||
                    !model.Accepts(caps.UsagePage, caps.Usage, caps.Input, caps.Output)) return false;
                size = caps.Input;
                return true;
            }
            finally { HidD_FreePreparsedData(data); }
        }

        internal static bool GetIdentity(SafeFileHandle file, out HidAttributes attrs, out HidCaps caps)
        {
            attrs = new HidAttributes { Size=Marshal.SizeOf(typeof(HidAttributes)) };
            caps = new HidCaps();
            IntPtr data;
            if(!HidD_GetAttributes(file,ref attrs) || !HidD_GetPreparsedData(file,out data))return false;
            try { return HidP_GetCaps(data,out caps)==0x00110000; }
            finally { HidD_FreePreparsedData(data); }
        }

        internal static IEnumerable<string> DevicePaths()
        {
            Guid hid;
            HidD_GetHidGuid(out hid);
            IntPtr devices = SetupDiGetClassDevsW(ref hid, IntPtr.Zero, IntPtr.Zero, 0x12);
            if (devices == new IntPtr(-1)) throw new IOException("无法枚举 Windows HID 设备。");
            try
            {
                InterfaceData info = new InterfaceData { Size = Marshal.SizeOf(typeof(InterfaceData)) };
                for (uint n = 0; SetupDiEnumDeviceInterfaces(devices, IntPtr.Zero, ref hid, n, ref info); n++)
                {
                    int size;
                    SetupDiGetDeviceInterfaceDetailW(devices, ref info, IntPtr.Zero, 0, out size, IntPtr.Zero);
                    if (size < 8) continue;
                    IntPtr detail = Marshal.AllocHGlobal(size);
                    try
                    {
                        Marshal.WriteInt32(detail, IntPtr.Size == 8 ? 8 : 6);
                        if (SetupDiGetDeviceInterfaceDetailW(devices, ref info, detail, size, out size, IntPtr.Zero))
                            yield return Marshal.PtrToStringUni(IntPtr.Add(detail, 4));
                    }
                    finally { Marshal.FreeHGlobal(detail); }
                }
            }
            finally { SetupDiDestroyDeviceInfoList(devices); }
        }

        [StructLayout(LayoutKind.Sequential)]
        struct InterfaceData { public int Size; public Guid Class; public uint Flags; public IntPtr Reserved; }
        [StructLayout(LayoutKind.Sequential)]
        internal struct HidAttributes { public int Size; public ushort Vendor, Product, Version; }
        [StructLayout(LayoutKind.Sequential, Size = 64)]
        internal struct HidCaps { public ushort Usage, UsagePage, Input, Output; }

        [DllImport("hid.dll")] static extern void HidD_GetHidGuid(out Guid guid);
        [DllImport("hid.dll")]
        [return: MarshalAs(UnmanagedType.U1)]
        static extern bool HidD_GetAttributes(SafeFileHandle file, ref HidAttributes attrs);
        [DllImport("hid.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        [return: MarshalAs(UnmanagedType.U1)]
        static extern bool HidD_GetProductString(SafeFileHandle file, StringBuilder value, int bytes);
        [DllImport("hid.dll")]
        [return: MarshalAs(UnmanagedType.U1)]
        static extern bool HidD_GetPreparsedData(SafeFileHandle file, out IntPtr data);
        [DllImport("hid.dll")]
        [return: MarshalAs(UnmanagedType.U1)]
        static extern bool HidD_FreePreparsedData(IntPtr data);
        [DllImport("hid.dll")] static extern int HidP_GetCaps(IntPtr data, out HidCaps caps);
        [DllImport("setupapi.dll")] static extern IntPtr SetupDiGetClassDevsW(ref Guid g, IntPtr e, IntPtr w, int flags);
        [DllImport("setupapi.dll")] static extern bool SetupDiEnumDeviceInterfaces(IntPtr list, IntPtr item, ref Guid g, uint n, ref InterfaceData info);
        [DllImport("setupapi.dll")] static extern bool SetupDiGetDeviceInterfaceDetailW(IntPtr list, ref InterfaceData info, IntPtr detail, int size, out int needed, IntPtr item);
        [DllImport("setupapi.dll")] static extern bool SetupDiDestroyDeviceInfoList(IntPtr list);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
        internal static extern SafeFileHandle CreateFileW(string path, uint access, uint share, IntPtr security, uint mode, uint flags, IntPtr template);
        [DllImport("kernel32.dll")] internal static extern bool CancelIoEx(SafeFileHandle file, IntPtr overlap);
    }
}
