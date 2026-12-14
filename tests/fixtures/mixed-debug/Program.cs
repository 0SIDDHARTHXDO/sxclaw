using System;
using System.Runtime.InteropServices;
class Demo {
    [DllImport("Counter.dll", EntryPoint="Add")]
    public static extern int Add(int a, int b);
    static int Main() {
        Console.WriteLine(Add(17, 25));
        return 0;
    }
}
