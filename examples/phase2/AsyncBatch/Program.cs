using System;
using System.Threading;
using System.Threading.Tasks;

class Demo {
    static readonly TaskCompletionSource<int> gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
    static async Task<int> QuoteAsync<T>(int customer, int cents, T context) {
        int subtotal = cents * 2;
        int before = Environment.CurrentManagedThreadId;
        int[] fees = { 2, 5 };
        int discount = await gate.Task.ConfigureAwait(false);
        int total = subtotal - discount + fees[0];
        int after = Environment.CurrentManagedThreadId;
        if (context is null) throw new ArgumentNullException(nameof(context));
        return total;
    }

    static async Task<int> OrderAsync<T>(int customer, int cents, T context) {
        int quote = await QuoteAsync(customer, cents, context);
        int receipt = quote;
        return context is null ? 0 : receipt;
    }


    static async Task<int> ConfirmAsync<T>(int id, T context) {
        int value = await OrderAsync(id, 25, context);
        int confirmed = value;
        return confirmed;
    }

    // Exercise the bounded stack with a call chain deeper than the eight retained sites.
    static async Task<int> ApproveAsync<T>(int depth, int id, T context) {
        if (depth == 0) return await ConfirmAsync(id, context);
        return await ApproveAsync(depth - 1, id, context);
    }

    static int Main() {
        var orders = new Task<int>[256];
        for (int i=0; i<orders.Length; i++) {
            orders[i] = i%2==0 ? ApproveAsync(9, i, i) : ApproveAsync(9, i, i.ToString());
        }
        gate.SetResult(10);
        int total = 0;
        foreach (var result in Task.WhenAll(orders).GetAwaiter().GetResult()) total += result;
        Console.WriteLine($"Grand total {total}");
        return total == 10752 ? 0 : 1;
    }
}
