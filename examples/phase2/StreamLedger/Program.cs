using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

class StreamLedger {
    static int closed;
    static async IAsyncEnumerable<int> Events(int account) {
        try {
            await Task.Yield();
            int first = account * 10;
            yield return first;
            await Task.Delay(10).ConfigureAwait(false);
            yield return first + 2;
        } finally {
            Interlocked.Increment(ref closed);
        }
    }

    static async ValueTask<int> PriceAsync<T>(int account, T reference) {
        int amount = account * 20;
        await Task.Yield();
        int adjustment = reference is null ? 0 : 2;
        return amount + adjustment;
    }

    static async Task<int> SettleAsync(int account) {
        int total = 0;
        await foreach (int item in Events(account)) {
            total += item;
        }
        int price = await PriceAsync(account, "invoice");
        return total + price;
    }

    static async Task<int> CancelAsync(int account) {
        using var cancel = new CancellationTokenSource();
        try {
            cancel.Cancel();
            await Task.Delay(20, cancel.Token);
            return 0;
        } catch (OperationCanceledException) when (cancel.IsCancellationRequested) {
            await Task.Yield();
            return account;
        }
    }

    static async Task<int> Main() {
        Task<int> background;
        using (ExecutionContext.SuppressFlow()) background = Task.Run(() => SettleAsync(2));
        var cancellation = CancelAsync(7);
        await Task.WhenAny(background, cancellation);
        var result = await Task.WhenAll(background, cancellation);
        Console.WriteLine($"Settled {result[0]}, cancelled {result[1]}, closed {closed}");
        return result[0] == 84 && result[1] == 7 && closed == 1 ? 0 : 1;
    }
}
