// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Diagnostics;
using keyboardLab;

class RogHidTests {
    static void Check(bool ok,string text){if(!ok)throw new Exception(text);}
    static long At(long ms){return ms*Stopwatch.Frequency/1000;}
    static void Main(){
        Check(RogHid.MatchesPath("hid#vid_0b05&pid_1c7d&mi_02&col03#"),"path");
        Check(!RogHid.MatchesPath("hid#vid_0b05&pid_1c7de&mi_02"),"partial match");
        Check(RogHid.Accepts(0xb05,0x1c7d,0xffc0,10,21,0,false),"sensor");
        Check(RogHid.Accepts(0xb05,0x1c7d,0xff00,1,65,65,true),"command");
        Check(!RogHid.Accepts(0xb05,0x19af,0xff00,1,65,65,true),"other ASUS");
        Check(!RogHid.Accepts(0xb05,0x1c7d,0xff00,2,65,65,true),"usage");
        Check(!RogHid.Accepts(0xb05,0x1c7d,0xff00,1,65,66,true),"length");
        Check(!RogHid.Accepts(0xb05,0x1c7d,0xffc0,10,21,65,true),"event write");
        const string path="hid#vid_0b05&pid_1c7d&mi_02&col03#PRIVATE_SERIAL";
        var id=new FuzzyHid.HidAttributes{Vendor=0xb05,Product=0x1c7d,Version=0x123};
        var ctrl=new FuzzyHid.HidCaps{UsagePage=0xff00,Usage=1,Input=65,Output=65};
        var sensor=new FuzzyHid.HidCaps{UsagePage=0xffc0,Usage=10,Input=21};
        var scan=new RogHid.Scan();
        Check(scan.Problem().Contains("未列出"),"not enumerated");
        scan.AddId(path);
        scan.Add("control",id,ctrl,0);
        Check(scan.Problem().Contains("未匹配"),"no event collection");
        scan.Add(path,id,new FuzzyHid.HidCaps{UsagePage=0xffc1,Usage=1,Input=22},0);
        Check(scan.Size==22&&!scan.CanNotify,"passive fallback");
        scan.Add("alt",id,new FuzzyHid.HidCaps{UsagePage=0xffc0,Usage=1,Input=23},0);
        Check(scan.Size==23&&scan.Sensor=="alt","alternate usage");
        scan.Add(path,id,sensor,0);
        Check(scan.Size==21&&scan.Sensor==path&&scan.CanNotify&&scan.Problem()==null,"exact preferred");
        string diag=scan.Describe("ok");
        Check(diag.Contains("MI02 COL03")&&diag.Contains("FFC0/000A")&&!diag.Contains("PRIVATE")&&!diag.Contains("hid#"),"redaction");
        scan.Add("other",id,sensor,0);
        Check(scan.Problem().Contains("多个")&&!scan.CanNotify,"ambiguous");
        scan=new RogHid.Scan();
        scan.Add(path,id,sensor,32);
        Check(scan.Problem().Contains("占用")&&RogHid.ReadError(5).Contains("拒绝"),"win32 errors");
        scan.Add("control",id,ctrl,0);scan.Add(path,id,sensor,0);
        Check(!scan.CanNotify,"unknown collections inhibit writes");
        Check(!RogHid.Accepts(0xb05,0x1b7e,0xffc0,1,21,0,false),"HFX excluded");
        Check(!RogHid.Accepts(0xb05,0x1c7d,0xffc0,10,65,65,false),"control length");
        Check(!RogHid.Accepts(0xb05,0x1c7d,1,6,22,0,false),"ordinary keyboard");
        // M705 1.51 layout: a protected sibling must not disable MI01.
        const string prefix="hid#vid_0b05&pid_1c7d&mi_";
        var m705=new FuzzyHid.HidAttributes{Vendor=0xb05,Product=0x1c7d,Version=0x151};
        var m705Event=new FuzzyHid.HidCaps{UsagePage=0xffc0,Usage=1,Input=21};
        scan=new RogHid.Scan();
        scan.Add(prefix+"02&col02#",m705,new FuzzyHid.HidCaps{UsagePage=1,Usage=128,Input=2},0);
        scan.Add(path,m705,m705Event,0);
        scan.Add(prefix+"00&col01#",m705,new FuzzyHid.HidCaps{UsagePage=1,Usage=6,Input=9,Output=2},0);
        scan.Add(prefix+"02&col04#",default(FuzzyHid.HidAttributes),default(FuzzyHid.HidCaps),5);
        scan.Add(prefix+"03#",m705,new FuzzyHid.HidCaps{UsagePage=1,Usage=6,Input=20},0);
        Check(!scan.CanNotify,"no control");
        scan.Add(prefix+"01#",m705,ctrl,0);
        scan.Add(prefix+"00&col02#",m705,new FuzzyHid.HidCaps{UsagePage=1,Usage=6,Input=20},0);
        scan.Add(prefix+"02&col01#",m705,new FuzzyHid.HidCaps{UsagePage=12,Usage=1,Input=4},0);
        Check(scan.Found==8 && scan.CanNotify && scan.Output==prefix+"01#" && scan.Sensor==path,"M705 sibling access denied");
        scan.Add(prefix+"01#",m705,ctrl,0);
        Check(!scan.CanNotify,"duplicate control");
        foreach(string denied in new[]{"02&col03#","01#","00&col04#","02&col05#","02&col04#"}){
            scan=new RogHid.Scan();
            scan.Add(prefix+"01#",m705,ctrl,0);scan.Add(path,m705,m705Event,0);
            scan.Add(prefix+denied,m705,ctrl,denied=="02&col04#"?32:5);
            Check(!scan.CanNotify,"only known denied sibling");
        }
        var signal=new RogHid.Signal();
        signal.Observe(1000,'A',3500);signal.Tick(2000,1);signal.Tick(4000,0);
        signal.Tick(6000000,0);
        Check(signal.Seen==1 && signal.Missing==0 && !signal.NeedsRetry(6000000,0),"normal idle");
        signal.Tick(6100000,2);signal.Tick(6150000,0);signal.Observe(6190000,'D',0);signal.Tick(6300000,0);
        Check(signal.Missing==2 && signal.NeedsRetry(6300000,0) && !signal.NeedsRetry(6300000,5000000),"short taps and retry throttle");
        signal.Observe(6400000,'A',200);Check(signal.Missing==2,"stale D not masked by A");
        signal.Observe(6500000,'D',300);signal.Observe(6600000,'S',200);signal.Observe(6700000,'W',300);
        Check(signal.Missing==0 && signal.Seen==15 && signal.Counts[1]==1,"per-key recovery");
        foreach(bool enabled in new[]{true,false}){
            var cmd=RogHid.Notify(enabled);
            Check(cmd.Length==65 && cmd[0]==0 && cmd[1]==81 && cmd[2]==97 && cmd[3]==(enabled?1:0),"notify");
            for(int i=4;i<cmd.Length;i++)Check(cmd[i]==0,"padding");
        }
        var b=new byte[21];b[0]=3;b[1]=126;
        int key,value;
        for(int n=0;n<4;n++){
            b[2]=new byte[]{18,31,32,33}[n];
            for(int v=0;v<=350;v++){
                b[4]=(byte)(v&255);b[5]=(byte)(v>>8);
                Check(RogHid.Decode(b,21,out key,out value)&&key=="WASD"[n]&&value==v*10,"matrix / LE");
            }
        }
        foreach(int index in new[]{0,1,2,3,4}){
            byte old=b[index];b[index]=255;
            Check(!RogHid.Decode(b,21,out key,out value),"invalid report");
            b[index]=old;
        }
        Check(!RogHid.Decode(b,6,out key,out value),"truncated report");
        foreach(int size in new[]{20,21,22,23,24}){
            var padded=new byte[size];Array.Copy(b,padded,Math.Min(size,21));
            bool supported=size>=21&&size<=23;
            Check(RogHid.Accepts(0xb05,0x1c7d,0xffc0,1,size,0,false)==supported,"caps length");
            Check(RogHid.Decode(padded,size,out key,out value)==supported,"padded reports");
            if(supported)Check(value==3500&&key=='D',"mm");
            padded[1]=0x71;Check(!RogHid.Decode(padded,size,out key,out value),"no threshold reports");
        }
        string cancelled;
        try{RogHid.Open(()=>true,out cancelled);throw new Exception("cancel ignored");}catch(OperationCanceledException){}
        var preview=new PlayRecorder(IntPtr.Zero,At(12000),"cs2",true,()=>true);
        preview.Edge(At(12500),true);
        dynamic prog=preview.Progress(At(12700),12000000);
        Check(prog.elapsed==700 && prog.markers[0]==12500000,"preview and click alignment");
        var r=new PlayRecorder(IntPtr.Zero,0,"cs2",true,()=>true);
        for(int time=0;time<=241000;time+=4){
            if(time%1000==400){
                r.AddDepth(At(time),'A',time/1000*10);
                r.AddDepth(At(time),'Q',2100);
                r.AddDepth(At(time),'D',3510);
                r.AddDepth(At(time+8),'A',0);
            }
            if(time%1000==500)r.Edge(At(time),true);
            if(time%1000==520)r.Edge(At(time),false);
            r.Add(At(time),1000,0,0,0);
        }
        dynamic report=r.Finish(At(241000));
        long[][] windows=report.windows,depths=report.depths;
        Check(windows.Length==240&&depths.Length==240,"retention");
        for(int i=0;i<240;i++){
            long[] d=depths[i];
            Check(d.Length==6 && d[0]==-100000 && d[1]=='A' && d[2]==10*(i+1) && d[5]==0,"aligned raw reports");
            Check(windows[i][2]==1000,"independent Windows channel");
        }
        Console.WriteLine("ROG 21-23 byte HID, selection, redaction, 1404 depths, notification and 240 aligned windows OK");
    }
}