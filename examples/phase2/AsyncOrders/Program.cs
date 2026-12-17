using System;
using System.Threading;
using System.Threading.Tasks;

class Demo {
    static readonly TaskCompletionSource<int> gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
    static async Task<int> QuoteAsync(int customer, int cents) {
        int subtotal = cents * 2;
        int before = Environment.CurrentManagedThreadId;
        int[] fees = { 2, 5 };
        int discount = await gate.Task.ConfigureAwait(false);
        int total = subtotal - discount + fees[0];
        int after = Environment.CurrentManagedThreadId;
        Console.WriteLine($"Customer {customer} total {total}, switched threads {before != after}");
        return total;
    }

    static async Task<int> OrderAsync(int customer, int cents) {
        int quote = await QuoteAsync(customer, cents);
        int receipt = quote;
        return receipt;
    }

    static int Main() {
        Task<int> first = OrderAsync(1, 15);
        Task<int> second = OrderAsync(2, 25);
        gate.SetResult(10);
        var totals = Task.WhenAll(first, second).GetAwaiter().GetResult();
        Console.WriteLine($"Grand total {totals[0] + totals[1]}");
        return totals[0] == 22 && totals[1] == 42 ? 0 : 1;
    }
}
