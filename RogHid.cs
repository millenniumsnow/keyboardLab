// SPDX-License-Identifier: GPL-3.0-only
// ROG Falchion Ace 75 HE (M705). Protocol attribution in THIRD_PARTY.md.
using System;
using System.IO;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace keyboardLab
{
    // One polling thread owns both handles. A quiet device keeps the same
    // overlapped read pending. No fake frames or keyboard-state inference here.
    internal sealed class RogHid : IDisposable
    {
        readonly byte[] input;
        readonly FileStream travel;
        FileStream control;
        IAsyncResult pending, refresh;
        internal bool Subscribed {get;private set;}

        // Safe to display and copy: numeric descriptors only. Never include a
        // device path, serial number, instance identifier or any report bytes.
        internal sealed class Scan {
            readonly StringBuilder lines=new StringBuilder();
            readonly SortedSet<string> ids=new SortedSet<string>();
            internal int Found,Unknown,Controls,Best,Count,Size,Denied;
            internal string Sensor,Output;
            internal bool CanNotify {get{return Count==1 && Controls==1 && Unknown==0 && Best>=2;}}
            internal void AddId(string path){
                var m=Regex.Match(path,@"#VID_0B05&PID_([0-9A-F]{4})(?=[&#])",RegexOptions.IgnoreCase);
                if(m.Success)ids.Add(m.Groups[1].Value.ToUpperInvariant());
            }
            static string Part(string path,string key){
                var m=Regex.Match(path,"&"+key+@"([0-9A-F]{2})(?=[&#])",RegexOptions.IgnoreCase);
                return m.Success?m.Groups[1].Value.ToUpperInvariant():"--";
            }
            internal void Add(string path, FuzzyHid.HidAttributes a, FuzzyHid.HidCaps c, int error){
                Found++;
                string mi=Part(path,"MI_"),col=Part(path,"COL");
                lines.Append("MI"+mi+" COL"+col+"  ");
                if(error!=0 || a.Vendor!=0x0B05 || a.Product!=0x1C7D){
                    Unknown++;
                    if(error==5 || error==32)Denied=error;
                    lines.AppendLine(error>0?"Win32 "+error:"identity unavailable");
                    return;
                }
                int score=Rank(c.UsagePage,c.Usage,c.Input,mi=="02" && col=="03");
                bool cmd=Accepts(a.Vendor,a.Product,c.UsagePage,c.Usage,c.Input,c.Output,true);
                lines.AppendLine(String.Format("v{0:X4} {1:X4}/{2:X4} in{3} out{4}{5}",a.Version,
                    c.UsagePage,c.Usage,c.Input,c.Output,cmd?" control":score>0?" event":""));
                if(cmd){Controls++;Output=path;}
                if(score==0 || score<Best)return;
                if(score>Best){Best=score;Count=0;}
                Count++;Sensor=path;Size=c.Input;
            }
            internal string Describe(string status){
                return "keyboardLab 2.2.1 / ROG ACE 75 HE\r\nASUS PID  "+
                    (ids.Count==0?"none":String.Join(", ",ids))+"\r\nM705 (0B05:1C7D)  "+Found+
                    " HID\r\n"+lines.ToString()+status;
            }
            internal string Problem(){
                if(Found==0)return "Windows 未列出 75 HE（0B05:1C7D）。请用 USB 数据线直连后重试。";
                if(Count>1)return "检测到多个 75 HE 键程接口。请只保留一把键盘再连接。";
                if(Count==0 && Denied!=0)return ReadError(Denied);
                if(Count==0)return "已找到 75 HE，但键程接口未匹配。请退出奥创和 Gear Link，拔插键盘后重连。";
                return null;
            }
        }

        internal static string ReadError(int error){
            string code=error>0?"（Windows "+error+"）":"";
            if(error==32 || error==5)
                return "75 HE 接口"+(error==32?"被占用":"访问被拒绝")+code+"。请退出奥创和 Gear Link，重新插拔再试。";
            return "75 HE 键程接口打开失败"+code+"。请拔插键盘后重新连接。";
        }
        internal static bool MatchesPath(string path) {
            return Regex.IsMatch(path,@"#VID_0B05&PID_1C7D(?=[&#])",RegexOptions.IgnoreCase);
        }

        static bool SupportedSize(int n){return n>=21 && n<=23;}
        static int Rank(ushort page,ushort usage,int size,bool knownLocation){
            if(!SupportedSize(size))return 0;
            if(page==0xFFC0)return usage==10?3:2;
            // A different vendor page is passive-only at the known event location.
            return knownLocation && (page==0xFFC1 || page==0xFFC2) ? 1 : 0;
        }
        internal static bool Accepts(ushort vid,ushort pid,ushort page,ushort usage,int input,int output,bool command) {
            return vid==0x0B05 && pid==0x1C7D && (command
                ? page==0xFF00 && usage==1 && output==65 && input==65
                : Rank(page,usage,input,false)>0);
        }
        static SafeFileHandle GetHandle(string path,uint access) {
            return FuzzyHid.CreateFileW(path,access,3,IntPtr.Zero,3,0x40000080,IntPtr.Zero);
        }
        static Scan Inspect(){
            var scan=new Scan();
            foreach(string path in FuzzyHid.DevicePaths()){
                scan.AddId(path);
                if(!MatchesPath(path))continue;
                FuzzyHid.HidAttributes a=new FuzzyHid.HidAttributes();
                FuzzyHid.HidCaps c=new FuzzyHid.HidCaps();
                int error=0;
                using(var h=GetHandle(path,0)){
                    if(h.IsInvalid)error=Marshal.GetLastWin32Error();
                    else if(FuzzyHid.GetIdentity(h,out a,out c)){
                        scan.Add(path,a,c,0);continue;
                    }
                }
                // Some stacks only return usable caps on a shared read handle.
                using(var h=GetHandle(path,0x80000000u)){
                    if(h.IsInvalid)error=Marshal.GetLastWin32Error();
                    else error=FuzzyHid.GetIdentity(h,out a,out c)?0:-1;
                }
                scan.Add(path,a,c,error);
            }
            return scan;
        }
        static FileStream Connect(Scan scan,bool command,out int error) {
            string path=command?scan.Output:scan.Sensor;
            error=-1;
            var h=GetHandle(path,command?0xC0000000u:0x80000000u);
            try {
                if(h.IsInvalid){error=Marshal.GetLastWin32Error();return null;}
                FuzzyHid.HidAttributes a;
                FuzzyHid.HidCaps c;
                if(!FuzzyHid.GetIdentity(h,out a,out c) || a.Vendor!=0x0B05 || a.Product!=0x1C7D)return null;
                if(command){
                    if(!scan.CanNotify || !Accepts(a.Vendor,a.Product,c.UsagePage,c.Usage,c.Input,c.Output,true))return null;
                }else if(c.Input!=scan.Size || Rank(c.UsagePage,c.Usage,c.Input,scan.Best==1)!=scan.Best)return null;
                var result=new FileStream(h,command?FileAccess.Write:FileAccess.Read,1,true);
                error=0;h=null;return result;
            } finally {if(h!=null)h.Dispose();}
        }

        internal static RogHid Open(Func<bool> cancelled, out string diagnostic) {
            diagnostic="keyboardLab 2.2.1 / ROG ACE 75 HE\r\nHID enumeration failed";
            for(int attempt=1;;attempt++){
                if(cancelled())throw new OperationCanceledException();
                var scan=Inspect();
                string problem=scan.Problem();
                int error=0;
                diagnostic=scan.Describe("scan "+attempt);
                var stream=problem==null?Connect(scan,false,out error):null;
                if(stream==null){
                    diagnostic=scan.Describe("scan "+attempt+" / "+(problem??ReadError(error)));
                    if(attempt>=3 || scan.Count>1)throw new IOException(problem??ReadError(error));
                    Thread.Sleep(250);continue;
                }
                var session=new RogHid(stream,scan.Size);
                try {
                    session.Begin();
                    if(cancelled())throw new OperationCanceledException();
                    string status=scan.CanNotify?session.Subscribe(scan):"passive";
                    diagnostic=scan.Describe("read "+scan.Size+" B / "+status);
                    return session;
                } catch {session.Dispose();throw;}
            }
        }
        RogHid(FileStream stream,int size){travel=stream;input=new byte[size];}
        void Begin(){pending=travel.BeginRead(input,0,input.Length,null,null);}

        internal static bool Decode(byte[] data,int count,out int key,out int microns) {
            key=microns=0;
            if(!SupportedSize(count) || data==null || data.Length<count || !SupportedSize(data.Length) || data[0]!=3 ||
                data[1]!=0x7E || data[3]!=0)return false;
            int raw=data[4] | (data[5]<<8);
            if(raw>350)return false;
            switch(data[2]) {
                case 18:key='W';break;
                case 31:key='A';break;
                case 32:key='S';break;
                case 33:key='D';break;
                default:return false;
            }
            microns=raw*10;return true;
        }
        internal bool TryRead(out int key,out int microns) {
            key=microns=0;
            try {
                // Bound the work per digital tick even if unrelated reports flood in.
                for(int i=0;i<16 && pending.IsCompleted;i++) {
                    var task=pending;pending=null;
                    int n=travel.EndRead(task);
                    if(n==0)throw new EndOfStreamException();
                    bool valid=Decode(input,n,out key,out microns);
                    Array.Clear(input,0,input.Length);
                    Begin();
                    if(valid)return true;
                }
                return false;
            } catch(IOException e) {throw new IOException("ROG 键程接口已断开，请重新连接。",e);}
        }

        internal static byte[] Notify(bool enable) {
            var b=new byte[65];
            b[1]=0x51;b[2]=0x61;b[3]=(byte)(enable?1:0);
            return b;
        }
        IAsyncResult Send(bool enable) {
            byte[] b=Notify(enable);
            return control.BeginWrite(b,0,b.Length,null,null);
        }
        static bool Finish(FileStream stream,IAsyncResult task,bool writing) {
            if(task==null)return true;
            // Cancel and drain overlapped I/O before releasing its buffers.
            bool ready=task.IsCompleted || (writing && task.AsyncWaitHandle.WaitOne(250));
            try {
                if(!ready)FuzzyHid.CancelIoEx(stream.SafeFileHandle,IntPtr.Zero);
                if(writing)stream.EndWrite(task);else stream.EndRead(task);
                return true;
            } catch(IOException){return false;}
              catch(OperationCanceledException){return false;}
        }
        string Subscribe(Scan scan) {
            try {
                int error;
                control=Connect(scan,true,out error);
                if(control==null)return "control unavailable ("+error+")";
                Subscribed=Finish(control,Send(true),true);
                return Subscribed?"notify requested":"notify failed";
            } catch(IOException){} catch(UnauthorizedAccessException){}
            return "control unavailable";
        }
        internal void Refresh() {
            if(!Subscribed || (refresh!=null && !refresh.IsCompleted))return;
            try {
                Finish(control,refresh,true);refresh=null;
                refresh=Send(true);
            } catch(IOException){}
        }
        public void Dispose() {
            if(control!=null) {
                try {
                    Finish(control,refresh,true);
                    if(Subscribed)Finish(control,Send(false),true);
                } catch(IOException){} finally {control.Dispose();control=null;}
            }
            try {Finish(travel,pending,false);pending=null;}
            finally {travel.Dispose();}
        }
    }
}
