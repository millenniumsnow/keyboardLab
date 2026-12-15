using System;
using System.IO;
using System.Web.Script.Serialization;
using keyboardLab;

class DeviceTests
{
    static void Put(byte[] d,int pos,int number){
        d[1+pos]=(byte)(number >> 8); d[2+pos]=(byte)number;
    }
    static byte[] Reply(byte[] q){
        byte[] data=new byte[385];
        if(q[0]==30){
            bool w=q[3]==2;
            Put(data,4,w?26:4);if(!w){Put(data,6,22);Put(data,8,7);}
            return data;
        }
        if(q[0]!=2 || q[1]!=150) throw new Exception("unexpected header");
        switch(q[2]){
            case 0: data[6]=2;break;
            case 36: Put(data,3,3400);Put(data,5,100);Put(data,7,5);Put(data,9,3400);Put(data,11,10);Put(data,13,5);break;
            case 11: Put(data,3,100);Put(data,5,100);break;
            case 16: for(int i=0;i<75;i++)Put(data,6+2*i,3200);break;
            case 13: Put(data,8,q[7]==1?400:100);Put(data,10,200);Put(data,12,300);break;
            case 14: for(int i=0;i<q[7];i++){data[9+i*5]=1;Put(data,9+i*5,100);Put(data,11+i*5,150);}break;
            case 28:
                if(q[7]==1)Put(data,10,700);
                else {Put(data,10,1800);Put(data,15,2200);Put(data,20,3100);}
                break;
            default:throw new Exception("unexpected query");
        }
        return data;
    }
    static void Main(){
        if(AtkModel.Find(1,0x12A6)!=null||AtkModel.Find(0x373b,0)!=null)throw new Exception("unknown PID accepted");
        foreach(var pid in new ushort[]{0x12A6,0x1267,0x11c5,0x119a,0x1112,0x10b0,0x113b,0x11d0}){
            var m=AtkModel.Find(0x373b,pid);
            if(m==null||!m.Accepts(0xff60,0x61,385,385)||m.Accepts(1,1,385,385)||m.Accepts(0xff60,0x61,33,385))
                throw new Exception("bad interface filter");
            var sensor=new AtkSensor(m,Reply);
            dynamic cfg=sensor.GetConfig();
            if(cfg.w.actuation!=.4 || cfg.a.actuation!=.1 || cfg.s.actuation!=.2 || cfg.d.actuation!=.3 ||
                cfg.s.press!=.15 || cfg.w.release!=.1 || cfg.travel!=3.2)throw new Exception("settings");
            int a,d,w,s;
            sensor.ReadDepth(out a,out d,out w,out s);
            if(a!=1800||d!=3100||w!=700||s!=2200)throw new Exception("WASD order");
            {
                var wrong=new AtkSensor(m,q=>new byte[385]);
                try{wrong.GetConfig();throw new Exception("unexpected layout accepted");}catch(IOException){}
            }
        }
        Console.WriteLine("Device identity, layout rejection, configuration and pressure mapping OK");
    }
}
