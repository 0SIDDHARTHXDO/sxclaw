using System;
using System.Threading;
using System.Threading.Tasks;

public sealed class Invoice : IAsyncDisposable {
    public static int Released;
    public static int Retries;
    public async ValueTask DisposeAsync() {
        await Task.Yield();
        Interlocked.Increment(ref Released);
    }

    public static async ValueTask<int> ReadAsync(int batch) {
        await using var lease = new Invoice();
        try {
            await Task.Yield();
            if (batch % 8 == 0) throw new TimeoutException();
        } catch (TimeoutException) when (batch > 0) {
            Interlocked.Increment(ref Retries);
            await Task.Delay(5).ConfigureAwait(false);
        } finally {
            await Task.Yield();
        }
        return batch * 10;
    }
}
