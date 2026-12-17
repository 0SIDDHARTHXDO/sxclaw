using System;
using System.Runtime.InteropServices;
class Demo {
    [DllImport("Counter.dll")] static extern long Add(long credits, long debits);
    static int Main() {
        long credits = 0, debits = 0;
        for (int i = 0; i < 500000; ++i) {
            credits += 100000 + i;
            debits += 100000 + i;
        }
        long balance = Add(credits + 42, debits);
        balance = Audit.Apply(balance);
        Console.WriteLine($"Transactions: 1000000, balance: {balance}");
        return balance == 42 ? 0 : 1;
    }
}
