// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace keyboardLab
{
    // Only registered while recording. WinForms still calls DefWindowProc for WM_INPUT.
    public sealed class MouseInput : IDisposable
    {
        const int WM_INPUT = 0x00FF;
        const uint RIDEV_REMOVE = 1, RIDEV_INPUTSINK = 0x100, RID_INPUT = 0x10000003;
        const ushort LeftDown = 1, LeftUp = 2;

        [StructLayout(LayoutKind.Sequential)]
        struct Device
        {
            public ushort UsagePage, Usage;
            public uint Flags;
            public IntPtr Target;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct Header
        {
            public uint Type, Size;
            public IntPtr DeviceHandle, Param;
        }

        // RAWMOUSE's button flags occupy the low word of the DWORD at offset 4.
        // Leave movement, wheel and device-specific fields inaccessible.
        [StructLayout(LayoutKind.Explicit, Size = 24)]
        struct MouseData
        {
            [FieldOffset(4)] public ushort Buttons;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct Packet
        {
            public Header Header;
            public MouseData Mouse;
        }

        [DllImport("user32.dll", SetLastError = true)]
        static extern bool RegisterRawInputDevices(ref Device device, uint count, uint size);
        [DllImport("user32.dll")]
        static extern uint GetRawInputData(IntPtr handle, uint command, out Packet packet, ref uint size, uint headerSize);
        [DllImport("user32.dll")] static extern int GetMessageTime();
        [DllImport("kernel32.dll")] static extern uint GetTickCount();

        static readonly uint HeaderSize = (uint)Marshal.SizeOf(typeof(Header));
        static readonly uint PacketSize = (uint)Marshal.SizeOf(typeof(Packet));
        static readonly uint DeviceSize = (uint)Marshal.SizeOf(typeof(Device));
        bool disposed;
        long previous;
        public event Action<long, bool> LeftEdge;

        static bool Register(IntPtr hwnd, uint flags)
        {
            var device = new Device { UsagePage = 1, Usage = 2, Flags = flags, Target = hwnd };
            return RegisterRawInputDevices(ref device, 1, DeviceSize);
        }

        public MouseInput(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero) throw new ArgumentException("需要有效的窗口句柄。", "hwnd");
            if (!Register(hwnd, RIDEV_INPUTSINK))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "无法注册鼠标原始输入，请重新启动 keyboardLab。");
        }

        public void ProcessMessage(ref Message message)
        {
            if (disposed || message.Msg != WM_INPUT) return;
            Packet packet;
            uint size = PacketSize;
            if (GetRawInputData(message.LParam, RID_INPUT, out packet, ref size, HeaderSize) != PacketSize
                || packet.Header.Type != 0) return;
            ushort flags = packet.Mouse.Buttons;
            if ((flags & (LeftDown | LeftUp)) == 0) return;
            var handler = LeftEdge;
            if (handler == null) return;

            // Compensate for GUI dispatch delay on the same Stopwatch clock as the HID samples.
            // Both Win32 times wrap at 2^32 ms. Preserve edge order across clock rounding.
            uint queued = unchecked((uint)GetMessageTime());
            uint delay = unchecked(GetTickCount() - queued);
            long ticks = Stopwatch.GetTimestamp();
            if (delay < 0x80000000) ticks -= (long)(delay * (Stopwatch.Frequency / 1000.0));
            previous = Math.Max(previous, ticks);
            if ((flags & LeftDown) != 0) handler(previous, true);
            if ((flags & LeftUp) != 0) handler(previous, false);
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            LeftEdge = null;
            Register(IntPtr.Zero, RIDEV_REMOVE);
        }
    }
}
