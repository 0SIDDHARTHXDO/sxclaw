using System.ComponentModel;
namespace StudioTools;

public sealed class AlarmMeter : Meter {
    [DefaultValue(80)]
    public int Threshold { get; set; } = 80;
}

[ToolboxItem(false)]
public sealed class InternalMeter : Meter {}
