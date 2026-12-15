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
        Console.WriteLine("ROG synthetic HID, 1404 depths, notification and 240 aligned windows OK");
    }
}