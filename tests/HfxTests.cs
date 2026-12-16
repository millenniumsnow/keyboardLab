// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Collections.Generic;
using System.IO;
using keyboardLab;

class HfxTests {
    static void Check(bool ok,string test){if(!ok)throw new Exception(test);}
    static byte[] Row(params int[] entries){
        var b=new byte[65];b[1]=4;b[2]=32;b[3]=4;
        for(int i=0;i<entries.Length;i+=2) {
            int j=4+i/2*3;
            b[j]=(byte)entries[i];b[j+1]=(byte)entries[i+1];b[j+2]=(byte)(entries[i+1]>>8);
        }
        return b;
    }
    static readonly byte[][] Allowed={
        new byte[]{250,0,211,165},new byte[]{250,16,0,0,1},new byte[]{4,23,0,0,0,0,0,0,0,0,4},
        new byte[]{4,4,1},new byte[]{250,16,0,0,0},new byte[]{250,0,0,0}
    };
    sealed class Fake:IHfxPort {
        public string commands="";
        public int reject=-1,throwOn=-1;
        public bool disposed;
        public Queue<byte[]> incoming=new Queue<byte[]>();
        public void Send(byte[] packet) {
            Check(packet.Length==65&&packet[0]==0,"packet format");
            int i=0;
            for(;i<Allowed.Length;i++){
                var expected=new byte[65];Allowed[i].CopyTo(expected,1);
                if(BitConverter.ToString(packet)==BitConverter.ToString(expected))break;
            }
            Check(i<6,"unlisted request");
            commands+=i;
            if(i==throwOn)throw new IOException("disconnected");
            if(i!=2&&i!=3)incoming.Enqueue(i==reject?new byte[65]:packet);
        }
        public bool Receive(byte[] b,int ms){
            if(incoming.Count==0)return false;
            incoming.Dequeue().CopyTo(b,0);return true;
        }
        public void Dispose(){disposed=true;}
    }
    static void Main() {
        Check(HfxPort.Accepts(0xb05,0x1b7e,0x160,0xff00,1,65,65),"M605");
        foreach(ushort pid in new ushort[]{0x19af,0x1c7d,0x1d1d})
            Check(!HfxPort.Accepts(0xb05,pid,0x160,0xff00,1,65,65),"other model");
        Check(!HfxPort.Accepts(0xb05,0x1b7e,0x159,0xff00,1,65,65),"unknown version");
        Check(!HfxPort.Accepts(0xb05,0x1b7e,0x160,0xffc0,1,21,0),"event collection");
        int last=0;
        for(int i=0;i<1280;i++){
            int next=HfxFrame.Microns(i);
            Check(next>=last && next<=4000 && next%20==0,"nonlinear table");
            last=next;
        }
        Check(HfxFrame.Microns(0)==0&&HfxFrame.Microns(20)==400&&HfxFrame.Microns(960)==3600,"breakpoints");
        try {HfxFrame.Microns(1280);throw new Exception("bad value accepted");}catch(IOException){}
        var frame=new HfxFrame();
        var w=Row(26,215);var asd=Row(7,560,22,65,4,1279);
        Check(!frame.Add(asd)&&!frame.Add(w)&&!frame.Add(Row(9,200))&&!frame.Add(asd),"stale W");
        Check(!frame.Add(w)&&!frame.Add(Row(4,0,22,0))&&!frame.Add(asd),"missing D");
        Check(!frame.Add(w)&&!frame.Add(new byte[64])&&!frame.Add(asd),"partial report");
        var f=new Fake();
        var h=HfxHid.Start(f);
        f.incoming.Enqueue(w);f.incoming.Enqueue(asd);
        int a,d,forward,s;
        h.ReadDepth(out a,out d,out forward,out s);
        Check(a==4000&&d==3000&&forward==2000&&s==1000,"four simultaneous channels");
        try {h.ReadDepth(out a,out d,out forward,out s);throw new Exception("stalled stream");}catch(IOException){}
        h.Dispose();h.Dispose();
        Check(h.ExitVerified&&f.commands=="012345"&&f.disposed,"teardown");
        for(int i=0;i<3;i++) {
            f=new Fake{reject=i,throwOn=i==2?2:-1};
            try{HfxHid.Start(f);throw new Exception("bad ack accepted");}catch(IOException){}
            Check(f.disposed&&f.commands==new[]{"05","0145","012345"}[i],"partial startup cleanup");
        }
        for(int i=0;i<3;i++) {
            f=new Fake();
            try{HfxHid.Start(f,null,()=>f.commands.Length==i);throw new Exception("cancel ignored");}catch(OperationCanceledException){}
            Check(f.disposed&&f.commands==new[]{"","05","0145"}[i],"cancel before next command");
        }
        bool warning=false;
        f=new Fake{throwOn=3};
        using(HfxHid.Start(f,()=>warning=true)){}
        Check(warning&&f.disposed&&f.commands=="012345","attempt all exit commands");
        Console.WriteLine("HFX synthetic identity, 1280 sensor levels, multi-key rows and cleanup OK");
    }
}
