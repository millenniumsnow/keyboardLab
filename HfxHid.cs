// SPDX-License-Identifier: GPL-3.0-only
// M605 protocol and stock switch breakpoints from Stevey233/rog-falchion-hfx-analog.
// See THIRD_PARTY.md for attribution and the MIT license.
using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace keyboardLab
{
    internal sealed class HfxFrame
    {
        // First raw value for each 0.02 mm step from 0.10 to 4.00 mm.
        static readonly int[] Levels={
            5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
            19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 32, 34,
            36, 38, 40, 41, 42, 43, 44, 45, 47, 49, 51, 53, 55, 57,
            59, 61, 63, 65, 68, 71, 74, 77, 80, 82, 84, 86, 88, 90,
            92, 94, 96, 98, 100, 103, 106, 109, 112, 115, 118, 121, 124, 127,
            130, 133, 136, 139, 142, 145, 148, 151, 154, 157, 160, 163, 166, 169,
            172, 175, 178, 181, 184, 187, 190, 195, 200, 205, 210, 215, 220, 225,
            230, 235, 240, 245, 250, 255, 260, 265, 271, 277, 283, 289, 295, 301,
            307, 313, 319, 325, 331, 337, 343, 349, 355, 362, 369, 376, 383, 390,
            397, 404, 411, 418, 425, 433, 441, 449, 457, 465, 474, 483, 492, 501,
            510, 520, 530, 540, 550, 560, 570, 580, 590, 600, 610, 620, 630, 640,
            650, 660, 675, 690, 705, 720, 735, 750, 765, 780, 795, 810, 825, 840,
            855, 870, 885, 900, 915, 930, 945, 960, 975, 990, 1005, 1020, 1035, 1050,
            1065, 1080, 1095, 1110, 1123, 1136, 1149, 1162, 1175, 1185, 1195, 1205, 1215, 1225,
        };
        internal static int Microns(int raw) {
            if(raw<0 || raw>1279)throw new IOException("HFX 传感器读数超出范围。");
            int i=Array.BinarySearch(Levels,raw);
            if(i<0)i=~i-1;
            return i<0 ? 0 : (i+5)*20;
        }

        // W and ASD are in adjacent rows. Discard partial or out-of-order
        // rows, never carry a cached key forward into a later measurement.
        int w=-1;
        internal int A,D,W,S;
        internal bool Add(byte[] packet) {
            if(packet.Length!=65 || packet[0]!=0 || packet[1]!=4 || packet[2]!=32 || packet[3]!=4) {
                w=-1;return false;
            }
            int a=-1,d=-1,s=-1,nextW=-1;
            for(int j=4;j<49;j+=3) {
                int code=packet[j];
                if(code!=4 && code!=7 && code!=26 && code!=22)continue;
                int depth=Microns(packet[j+1] | (packet[j+2]<<8));
                switch(code) {
                    case 4:a=depth;break;
                    case 7:d=depth;break;
                    case 26:nextW=depth;break;
                    case 22:s=depth;break;
                }
            }
            int previous=w;w=nextW;
            if(previous<0||a<0||d<0||s<0||nextW>=0)return false;
            A=a;D=d;W=previous;S=s;return true;
        }
    }

    internal interface IHfxPort : IDisposable {
        void Send(byte[] packet);
        bool Receive(byte[] packet,int ms);
    }

    internal sealed class HfxPort : IHfxPort
    {
        readonly FileStream stream;
        HfxPort(SafeFileHandle h){stream=new FileStream(h,FileAccess.ReadWrite,1,true);}
        internal static bool Accepts(ushort vid,ushort pid,ushort version,ushort page,ushort usage,int input,int output) {
            return vid==0x0B05 && pid==0x1B7E && version==0x0160 && page==0xff00 && usage==1 && input==65 && output==65;
        }
        internal static HfxPort Open() {
            string target=null;
            foreach(string path in FuzzyHid.DevicePaths()) {
                if(path.IndexOf("#VID_0B05&PID_1B7E&MI_01#",StringComparison.OrdinalIgnoreCase)<0)continue;
                if(target!=null)throw new IOException("请只连接一把魔导士 ACE HFX。");
                target=path;
            }
            if(target==null)throw new IOException("未找到魔导士 ACE HFX 标准版，请检查 USB 连接。");
            var h=FuzzyHid.CreateFileW(target,0xC0000000,3,IntPtr.Zero,3,0x40000080,IntPtr.Zero);
            try {
                FuzzyHid.HidAttributes a;FuzzyHid.HidCaps c;
                if(h.IsInvalid || !FuzzyHid.GetIdentity(h,out a,out c))
                    throw new IOException("无法打开 HFX 接口，请关闭 Gear Link 和其他键程监测软件。");
                if(!Accepts(a.Vendor,a.Product,a.Version,c.UsagePage,c.Usage,c.Input,c.Output))
                    throw new IOException("HFX 接口或版本不匹配。仅适配 M605 USB 1.60，请使用通用 WASD。");
                var port=new HfxPort(h);h=null;
                try {
                    if(port.Receive(new byte[65],350))throw new IOException("HFX 接口正忙，请退出其他监测工具后再试。");
                    return port;
                }catch{port.Dispose();throw;}
            } finally {if(h!=null)h.Dispose();}
        }
        bool Transfer(byte[] b,bool write,int ms) {
            var task=write?stream.BeginWrite(b,0,b.Length,null,null):stream.BeginRead(b,0,b.Length,null,null);
            using(var done=task.AsyncWaitHandle) {
                bool timeout=!done.WaitOne(ms);
                if(timeout)FuzzyHid.CancelIoEx(stream.SafeFileHandle,IntPtr.Zero);
                try {
                    if(write)stream.EndWrite(task);
                    else if(stream.EndRead(task)!=65)throw new IOException("HFX 报告长度异常。");
                } catch(OperationCanceledException){if(timeout)return false;throw;}
                  catch(IOException){if(timeout)return false;throw;}
                return true;
            }
        }
        public void Send(byte[] b) {
            if(!Transfer(b,true,250))throw new IOException("HFX 请求超时。");
        }
        public bool Receive(byte[] b,int ms){return Transfer(b,false,ms);}
        public void Dispose(){stream.Dispose();}
    }

    internal sealed class HfxHid : IKeyboard
    {
        // Fixed, allowlisted sequence only. No arbitrary request API in the UI.
        static readonly byte[][] Commands={
            new byte[]{0xfa,0,0xd3,0xa5},
            new byte[]{0xfa,0x10,0,0,1},
            new byte[]{4,0x17,0,0,0,0,0,0,0,0,4},
            new byte[]{4,4,1},
            new byte[]{0xfa,0x10,0,0,0},
            new byte[]{0xfa,0,0,0}
        };
        readonly IHfxPort port;
        readonly byte[] packet=new byte[65];
        readonly HfxFrame frame=new HfxFrame();
        int stage;
        bool closed;
        internal bool ExitVerified {get;private set;}
        readonly Action failed;
        HfxHid(IHfxPort port,Action failed){this.port=port;this.failed=failed;}
        internal static HfxHid Start(IHfxPort port,Action failed=null,Func<bool> cancelled=null) {
            var h=new HfxHid(port,failed);
            try {
                for(int i=0;i<3;i++){
                    if(cancelled!=null && cancelled())throw new OperationCanceledException();
                    h.stage=i+1;
                    h.Send(i);
                    if(i<2 && !h.Echo(i))throw new IOException("HFX 未确认启动步骤 "+(i+1)+"，已停止。");
                }
                return h;
            }catch{h.Dispose();throw;}
        }
        void Send(int i){
            var b=new byte[65];Commands[i].CopyTo(b,1);port.Send(b);
        }
        bool Echo(int i){
            var cmd=Commands[i];
            var clock=Stopwatch.StartNew();
            for(int tries=0;tries<64 && clock.ElapsedMilliseconds<400;tries++){
                if(!port.Receive(packet,Math.Max(1,400-(int)clock.ElapsedMilliseconds)))return false;
                if(packet[0]!=0 || (packet[1]==255 && packet[2]==170))return false;
                int n=0;
                while(n<cmd.Length && packet[n+1]==cmd[n])n++;
                if(n==cmd.Length)return true;
                if(i<2)return false;
            }
            return false;
        }
        public object GetConfig(){return Model();}
        internal static object Model(){
            return new {name="ROG 魔导士 ACE HFX",hfx=true,experimental=true,wasd=true,
                travel=4.0,step=.1,rtStep=.1,actMin=.1,actMax=4.0,rtMin=.1,rtMax=2.5};
        }
        public void ReadDepth(out int a,out int d,out int w,out int s){
            for(int n=0;n<20;n++){
                if(!port.Receive(packet,180))break;
                bool ready;
                try {ready=frame.Add(packet);} finally {Array.Clear(packet,0,packet.Length);}
                if(ready){a=frame.A;d=frame.D;w=frame.W;s=frame.S;return;}
            }
            throw new IOException("未收到完整的 HFX 四键数据，已停止监测。");
        }
        public void Dispose(){
            if(closed)return;
            closed=true;
            bool ok=true;
            try {
                for(int i=6-stage;i<=5;i++) {
                    try {
                        Send(i);
                        if(i==3)Thread.Sleep(50);
                        else if(!Echo(i))ok=false;
                    }catch(Exception){ok=false;}
                }
                ExitVerified=ok;
            }finally{port.Dispose();}
            if(!ok){
                if(failed!=null)failed();
                else throw new IOException("未能确认 HFX 已退出测试模式。请拔插键盘后再使用。");
            }
        }
    }
}
