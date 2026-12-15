// SPDX-License-Identifier: GPL-3.0-only
// ROG Falchion Ace 75 HE (M705). Protocol attribution in THIRD_PARTY.md.
using System;
using System.IO;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace keyboardLab
{
    // One polling thread owns both handles. A quiet device keeps the same
    // overlapped read pending. No fake frames or keyboard-state inference here.
    internal sealed class RogHid : IDisposable
    {
        const int Size=21;
        readonly byte[] input=new byte[Size];
        readonly FileStream travel;
        FileStream control;
        IAsyncResult pending, refresh;
        internal bool Subscribed {get;private set;}

        internal static bool MatchesPath(string path) {
            const string id="#VID_0B05&PID_1C7D";
            int pos=path.IndexOf(id,StringComparison.OrdinalIgnoreCase);
            if(pos<0 || pos+id.Length>=path.Length)return false;
            char separator=path[pos+id.Length];
            return separator=='&'||separator=='#';
        }

        internal static bool Accepts(ushort vid,ushort pid,ushort page,ushort usage,int input,int output,bool command) {
            return vid==0x0B05 && pid==0x1C7D && (command
                ? page==0xFF00 && usage==1 && output==65 && input==65
                : page==0xFFC0 && usage==10 && input==Size);
        }

        static SafeFileHandle GetHandle(string path,uint access) {
            return FuzzyHid.CreateFileW(path,access,3,IntPtr.Zero,3,0x40000080,IntPtr.Zero);
        }
        static bool Check(SafeFileHandle file,bool command) {
            FuzzyHid.HidAttributes a;
            FuzzyHid.HidCaps c;
            return !file.IsInvalid && FuzzyHid.GetIdentity(file,out a,out c)
                && Accepts(a.Vendor,a.Product,c.UsagePage,c.Usage,c.Input,c.Output,command);
        }

        static FileStream Connect(string path,bool command) {
            if(path==null)return null;
            var h=GetHandle(path,command?0xC0000000u:0x80000000u);
            try {
                if(!Check(h,command))return null;
                var result=new FileStream(h,command?FileAccess.Write:FileAccess.Read,1,true);
                h=null;return result;
            } finally {if(h!=null)h.Dispose();}
        }

        internal static RogHid Open() {
            string sensor=null,output=null;
            int controls=0;
            bool uncertain=false;
            foreach(string path in FuzzyHid.DevicePaths()) {
                if(!MatchesPath(path))continue;
                using(var h=GetHandle(path,0)) {
                    if(h.IsInvalid){uncertain=true;continue;}
                    if(Check(h,false)) {
                        if(sensor!=null)throw new IOException("检测到多把 ROG 75 HE，请只保留一把再连接。");
                        sensor=path;
                    }else if(Check(h,true)) {output=path;controls++;}
                }
            }
            var input=Connect(sensor,false);
            if(input==null)throw new IOException("未找到魔导士 ACE 75 HE 的键程接口。请关闭 Gear Link，检查 USB 连接后重试。");
            var session=new RogHid(input);
            try {
                session.Begin();
                // No control writes when enumeration cannot establish uniqueness.
                if(controls==1 && !uncertain)session.Subscribe(output);
                return session;
            } catch {session.Dispose();throw;}
        }
        RogHid(FileStream stream){travel=stream;}
        void Begin(){pending=travel.BeginRead(input,0,input.Length,null,null);}

        internal static bool Decode(byte[] data,int count,out int key,out int microns) {
            key=microns=0;
            if(count!=Size || data==null || data.Length!=Size || data[0]!=3 ||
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
        void Subscribe(string path) {
            try {
                control=Connect(path,true);
                if(control!=null)Subscribed=Finish(control,Send(true),true);
            } catch(IOException){} catch(UnauthorizedAccessException){}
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
