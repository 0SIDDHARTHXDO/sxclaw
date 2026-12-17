using System;
using System.Threading.Tasks;
using System.Linq;

class Reconcile {
    static async Task<int> RunAsync(int batch) {
        int amount = await Invoice.ReadAsync(batch).ConfigureAwait(false);
        int tax = batch * 2;
        return amount + tax;
    }

    static async Task<int> Main() {
        var tasks = Enumerable.Range(1, 128).Select(RunAsync);
        var results = await Task.WhenAll(tasks);
        int total = results.Sum();
        Console.WriteLine($"Posted {total}, recovered {Invoice.Retries}, released {Invoice.Released}");
        if (total != 99072 || Invoice.Retries != 16 || Invoice.Released != 128) return 1;
        using var source = new System.Threading.CancellationTokenSource();
        var pending = WaitForApprovalAsync(source.Token);
        source.Cancel();
        try {
            await pending;
            return 2;
        } catch (OperationCanceledException error) when (error.CancellationToken == source.Token) {
            int released = Invoice.Released;
            Console.WriteLine($"Approval cancelled, released {released}");
            return pending.IsCanceled && released == 129 ? 0 : 3;
        }
    }

    static async Task WaitForApprovalAsync(System.Threading.CancellationToken token) {
        await using var lease = new Invoice();
        await Task.Delay(System.Threading.Timeout.Infinite, token).ConfigureAwait(false);
    }
}
