using System;
using System.Diagnostics;
using System.Web.Script.Serialization;
using System.IO;
using keyboardLab;

class TestRecorder {
    static long At(long ms){return ms*Stopwatch.Frequency/1000;}
    static void Main(string[] args){
        bool focused=false;
        long start=At(3600000);
        var r=new PlayRecorder(IntPtr.Zero,start,"cs2",false,()=>focused);
        int n=0;
        // Synthetic events only. No system input is registered or generated.
        for(long t=0;t<255000;t+=2) {
            long now=start+At(t);
            focused=t>=5000;
            long dt=t%1000;
            int left=(int)Math.Min(3200,Math.Max(0,Math.Min(dt-50,470-dt)*100));
            int right=(int)Math.Min(2400,Math.Max(0,Math.Min(dt-468,570-dt)*100));
            bool flip=(t/1000)%2==1;
            if(t<10000)left=right=0;
            r.Add(now,flip?right:left,flip?left:right,dt<400?3120:0,dt>780?2600:0);
            if(dt==540||dt==690)r.Edge(now,true);
            if(dt==578||dt==718)r.Edge(now,false);
            n++;
        }
        dynamic record=r.Finish(start+At(255000));
        long[][] windows=record.windows;
        if(record.clicks!=250||windows.Length!=240)throw new Exception("focus, burst or limit");
        if(windows[0][0]!=15540000||windows[0][1]!=-650000||windows[0][windows[0].Length-5]!=280000)throw new Exception("timestamp mismatch");
        if(windows[0][5]!=2600 || windows[0][4]!=0 || windows[0][4+155*5]!=3120)
            throw new Exception("W/S alignment");
        var json=new JavaScriptSerializer {MaxJsonLength=16000000};
        var data=json.Serialize(record);
        if(args.Length==1)File.WriteAllText(args[0],data);
        Console.WriteLine("OK {0} frames / {1} first clicks / {2} windows / {3} bytes",n,record.clicks,windows.Length,data.Length);
    }
}
