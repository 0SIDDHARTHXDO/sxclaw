sealed class Totals {
    public long Net;
    public bool Verified;
    public long NeverRead => throw new System.Exception("Watch must not invoke getters");
}
public static class Audit
{
    public static long Apply(long input)
    {
        Totals result = new Totals { Net = input, Verified = true };
        long[] fees = new long[] { 3, 7 };
        long fee = fees[0];
        return result.Net + fee - 3;
    }
}
