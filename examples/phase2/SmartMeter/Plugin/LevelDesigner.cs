using System;
using System.ComponentModel;
using System.ComponentModel.Design;
using System.Windows.Forms.Design;

namespace StudioTools;

// No dependency on the host application. Work through design-time services.
public sealed class LevelDesigner : ControlDesigner {
    public override DesignerActionListCollection ActionLists => new() { new Levels(Component) };

    private sealed class Levels(IComponent component) : DesignerActionList(component) {
        private PropertyDescriptor Level => TypeDescriptor.GetProperties(Component)["Level"]
            ?? throw new InvalidOperationException("The meter must expose Level.");
        public int Percent {
            get => (int)Level.GetValue(Component);
            set {
                var host = (IDesignerHost)Component.Site.GetService(typeof(IDesignerHost));
                var changes = (IComponentChangeService)host.GetService(typeof(IComponentChangeService));
                using var tx = host.CreateTransaction("Set level");
                var previous = Percent;
                changes.OnComponentChanging(Component, Level);
                Level.SetValue(Component, Math.Clamp(value, 0, 100));
                changes.OnComponentChanged(Component, Level, previous, Percent);
                tx.Commit();
            }
        }
        public void Normalize() => Percent = 75;
        public override DesignerActionItemCollection GetSortedActionItems() => new() {
            new DesignerActionPropertyItem(nameof(Percent), "Percent"),
            new DesignerActionMethodItem(this, nameof(Normalize), "Normalize level")
        };
    }
}
