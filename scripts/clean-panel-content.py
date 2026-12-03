from pathlib import Path

path = Path("apps/renderer/src/components/PanelContent.tsx")
text = path.read_text(encoding="utf-8")
start = text.find("function ChannelsPanel():")
end = text.find("type ScheduleForm = {")
if start < 0 or end < 0:
    raise SystemExit(f"markers not found start={start} end={end}")
cleaned = text[:start] + text[end:]
cleaned = cleaned.replace(
    """

function SettingsPanel(): React.JSX.Element {
  return <><SectionTitle eyebrow="LOCAL COMPUTER" title="Settings" /><div className="settings-groups">
    <ProviderSettings />
    <SearchProviderSettings />
    <section><h3><ShieldCheck size={15} /> Computer Use</h3><p>Disabled until Sentinel, screen permissions, and emergency stop pass their safety gates.</p><div className="setting-row"><span><strong>Computer Use</strong><small>Master permission</small></span><span className="disabled-badge"><LockKeyhole size={12} /> Disabled</span></div><div className="setting-row"><span><strong>Emergency stop</strong><small>Global Esc target ≤ 100 ms</small></span><kbd>Esc</kbd></div></section>
    <section><h3><Settings2 size={15} /> Application</h3>{[['Appearance', 'Dark theme'], ['Language', 'English / हिन्दी'], ['Updates', 'GitHub Releases'], ['Data', 'Local by default']].map(([key, value]) => <button className="setting-link" key={key}><span><strong>{key}</strong><small>{value}</small></span><ChevronRight size={14} /></button>)}</section>
    <section className="danger-note"><KeyRound size={16} /><span><strong>Keys remain local</strong><small>Cloud requests will use the provider you explicitly select.</small></span></section>
  </div></>
}
""",
    "\n",
)
path.write_text(cleaned, encoding="utf-8", newline="\n")
print("cleaned", len(cleaned.splitlines()), "lines")
