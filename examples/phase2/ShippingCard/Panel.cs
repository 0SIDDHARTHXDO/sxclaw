using System;
using System.Windows;
using System.Windows.Media;
using System.Windows.Controls;
using System.Windows.Input;
using MaterialDesignThemes.Wpf;
using MahApps.Metro.Controls;

public class ShippingCard : UserControl
{
    readonly ToggleSwitch delivery = new ToggleSwitch { Header = "Expedited dispatch" };
    readonly TextBlock label = new TextBlock { FontSize = 20, FontWeight = FontWeights.SemiBold };
    public ICommand ToggleDelivery { get; }
    public bool Express
    {
        get => delivery.IsOn;
        set { delivery.IsOn = value; Update(); }
    }
    void Update() => label.Text = Express ? "Next day delivery" : "Standard delivery";
    public ShippingCard()
    {
        foreach(var path in new[] { "Controls.xaml", "Fonts.xaml", "Themes/Light.Blue.xaml" })
            Resources.MergedDictionaries.Add(new ResourceDictionary {
                Source = new Uri("pack://application:,,,/MahApps.Metro;component/Styles/" + path)
            });
        delivery.Margin = new Thickness(0, 12, 0, 0);
        Width = 390;
        Height = 180;
        Background = Brushes.WhiteSmoke;
        Foreground = Brushes.MidnightBlue;
        ToggleDelivery = new Change(() => Express = !Express);
        delivery.Toggled += (s,e) => Update();
        var panel = new StackPanel { Margin = new Thickness(20) };
        panel.Children.Add(label);
        panel.Children.Add(delivery);
        Content = new Card { Background = Brushes.White, Foreground = Brushes.MidnightBlue, Content = panel, Margin = new Thickness(12) };
        Update();
    }
    sealed class Change(Action action) : ICommand
    {
        public event EventHandler CanExecuteChanged { add {} remove {} }
        public bool CanExecute(object parameter) => true;
        public void Execute(object parameter) => action();
    }
    [STAThread] public static int Main(string[] args)
    {
        var app = new Application();
        var card = new ShippingCard();
        if(args.Length==1 && args[0]=="--check"){
            card.ToggleDelivery.Execute(null);
            return card.Express && card.label.Text=="Next day delivery" ? 0 : 1;
        }
        return app.Run(new Window { Title = "Shipping", SizeToContent = SizeToContent.WidthAndHeight, Content = card });
    }
}
