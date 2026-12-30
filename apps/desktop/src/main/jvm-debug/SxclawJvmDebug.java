import com.sun.jdi.*;
import com.sun.jdi.connect.*;
import com.sun.jdi.event.*;
import com.sun.jdi.request.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/** A stdio DAP adapter over the JDK's JDI implementation. No external libraries or evaluations. */
class SxclawJvmDebug {
    private final InputStream in = System.in;
    private final OutputStream out = System.out;
    private volatile VirtualMachine vm;
    private volatile boolean closing;
    private boolean attached;
    private int sequence = 1;
    private int nextHandle = 1;
    private final Map<Integer, ThreadReference> threads = new ConcurrentHashMap<>();
    private final Map<Integer, StackFrame> frames = new ConcurrentHashMap<>();
    private final Map<Integer, Object> values = new ConcurrentHashMap<>();
    private record ArraySlice(ArrayReference array, int start, int length) {}
    // Stack, scope and array handles live for the whole stop. A second stack
    // request (e.g. switching threads) must not invalidate expanded locals.
    private int handle(Object value) {
        if (values.size() + frames.size() >= 32768)
            throw new IllegalStateException("Inspection limit reached. Step or resume before expanding more values.");
        int id = nextHandle++;
        values.put(id, value);
        return id;
    }
    private void arrayChildren(ArraySlice slice, List<Object> result) {
        if (slice.length() <= 200) {
            int index = slice.start();
            for (Value value : slice.array().getValues(index, slice.length()))
                result.add(variable("[" + index++ + "]", value));
            return;
        }
        int width = Math.max(200, 1 + (slice.length() - 1) / 100);
        int end = slice.start() + slice.length();
        for (int i = slice.start(); i < end;) {
            int count = Math.min(width, end - i);
            result.add(obj("name", "[" + i + "…" + (i + count - 1) + "]", "value", count + " elements",
                "variablesReference", handle(new ArraySlice(slice.array(), i, count))));
            i += count;
        }
    }
    private final Map<String, List<Integer>> breakpoints = new ConcurrentHashMap<>();
    private List<String> sourceRoots = List.of();

    public static void main(String[] args) throws Exception { new SxclawJvmDebug().run(); }
    private static Map<String, Object> obj(Object... pairs) {
        Map<String, Object> value = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) value.put((String) pairs[i], pairs[i + 1]);
        return value;
    }
    private synchronized void send(Map<String, Object> value) {
        try {
            value.put("seq", sequence++);
            byte[] bytes = Json.write(value).getBytes(StandardCharsets.UTF_8);
            out.write(("Content-Length: " + bytes.length + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            out.write(bytes); out.flush();
        } catch (IOException error) { close(); }
    }
    private void event(String name, Object body) { send(obj("type", "event", "event", name, "body", body)); }
    private void reply(Map<String, Object> request, Object body) {
        send(obj("type", "response", "request_seq", request.get("seq"), "command", request.get("command"), "success", true, "body", body));
    }
    private void fail(Map<String, Object> request, String message) {
        send(obj("type", "response", "request_seq", request.get("seq"), "command", request.get("command"), "success", false, "message", message));
    }
    private String line() throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        for (int value; (value = in.read()) != -1;) {
            if (value == '\n') return buffer.toString(StandardCharsets.US_ASCII).strip();
            if (buffer.size() > 8192) throw new IOException("DAP header limit");
            buffer.write(value);
        }
        return null;
    }
    private void run() throws Exception {
        try {
            while (!closing) {
                int length = -1;
                for (String header; (header = line()) != null && !header.isEmpty();) {
                    if (header.toLowerCase(Locale.ROOT).startsWith("content-length:")) length = Integer.parseInt(header.substring(15).strip());
                }
                if (length < 0) break;
                if (length > 4 * 1024 * 1024) throw new IOException("DAP frame limit");
                byte[] bytes = in.readNBytes(length);
                if (bytes.length != length) break;
                Map<String, Object> request = map(Json.parse(new String(bytes, StandardCharsets.UTF_8)));
                try { dispatch(request); }
                catch (VMDisconnectedException error) { fail(request, "The JVM disconnected."); }
                catch (Exception error) { fail(request, "JVM debugger request failed: " + error.getClass().getSimpleName()); }
            }
        } finally { close(); }
    }
    @SuppressWarnings("unchecked") private static Map<String, Object> map(Object value) { return value instanceof Map ? (Map<String, Object>) value : Map.of(); }
    private static List<?> list(Object value) { return value instanceof List ? (List<?>) value : List.of(); }
    private static String text(Object value) { return value instanceof String ? (String) value : ""; }
    private static int number(Object value) { return value instanceof Number ? ((Number) value).intValue() : 0; }
    private int threadId(ThreadReference thread) {
        for (var entry : threads.entrySet()) if (entry.getValue().uniqueID() == thread.uniqueID()) return entry.getKey();
        int id = nextHandle++; threads.put(id, thread); return id;
    }
    private ThreadReference thread(int id) { ThreadReference value = threads.get(id); if (value == null) throw new IllegalArgumentException("Unknown thread"); return value; }
    private void dispatch(Map<String, Object> request) throws Exception {
        String command = text(request.get("command"));
        Map<String, Object> args = map(request.get("arguments"));
        switch (command) {
            case "initialize" -> reply(request, obj("supportsConfigurationDoneRequest", true, "supportsConditionalBreakpoints", false, "supportsLogPoints", false, "supportsEvaluateForHovers", false, "supportsTerminateRequest", true));
            case "launch", "attach" -> {
                if (vm != null) throw new IllegalStateException("Already connected");
                sourceRoots = list(args.get("sourcePaths")).stream().map(SxclawJvmDebug::text).filter(s -> !s.isEmpty()).toList();
                if (command.equals("attach")) {
                    int port = number(args.get("port"));
                    if (port < 1 || port > 65535) throw new IllegalArgumentException("Invalid loopback port");
                    AttachingConnector connector = Bootstrap.virtualMachineManager().attachingConnectors().stream().filter(c -> c.name().equals("com.sun.jdi.SocketAttach")).findFirst().orElseThrow();
                    var parameters = connector.defaultArguments();
                    parameters.get("hostname").setValue("127.0.0.1"); parameters.get("port").setValue(Integer.toString(port)); parameters.get("timeout").setValue("10000");
                    vm = connector.attach(parameters); attached = true;
                    vm.suspend();
                } else {
                    String main = text(args.get("mainClass"));
                    if (!main.matches("[A-Za-z_$][A-Za-z0-9_.$]*")) throw new IllegalArgumentException("Invalid main class");
                    LaunchingConnector connector = Bootstrap.virtualMachineManager().defaultConnector();
                    var parameters = connector.defaultArguments();
                    StringBuilder mainArgs = new StringBuilder(main);
                    for (Object value : list(args.get("args"))) mainArgs.append(' ').append(quote(text(value)));
                    parameters.get("main").setValue(mainArgs.toString());
                    String classpath = String.join(File.pathSeparator, list(args.get("classPaths")).stream().map(SxclawJvmDebug::text).toList());
                    parameters.get("options").setValue(classpath.isEmpty() ? "" : "-cp " + quote(classpath));
                    parameters.get("suspend").setValue("true");
                    vm = connector.launch(parameters); attached = false;
                    Process process = vm.process();
                    pump(process.getInputStream(), "stdout"); pump(process.getErrorStream(), "stderr");
                }
                ClassPrepareRequest prepare = vm.eventRequestManager().createClassPrepareRequest(); prepare.setSuspendPolicy(EventRequest.SUSPEND_ALL); prepare.enable();
                startEvents(); reply(request, obj()); event("initialized", obj());
            }
            case "setBreakpoints" -> {
                String path = text(map(args.get("source")).get("path"));
                List<Integer> lines = new ArrayList<>(); List<Object> results = new ArrayList<>();
                for (Object value : list(args.get("breakpoints"))) {
                    Map<String, Object> point = map(value); int line = number(point.get("line"));
                    boolean supported = line > 0 && text(point.get("condition")).isEmpty() && text(point.get("logMessage")).isEmpty();
                    if (supported) lines.add(line);
                    results.add(obj("id", line, "line", line, "verified", false, "message", supported ? "Pending class preparation or executable line binding" : "Conditional/log breakpoints are not supported by this adapter"));
                }
                breakpoints.put(path, lines);
                for (BreakpointRequest old : new ArrayList<>(vm.eventRequestManager().breakpointRequests())) if (path.equals(old.getProperty("source"))) vm.eventRequestManager().deleteEventRequest(old);
                Set<Integer> bound = new HashSet<>();
                for (ReferenceType type : vm.allClasses()) bound.addAll(bind(type, path, lines));
                for (Object value : results) if (bound.contains(number(map(value).get("line")))) { map(value).put("verified", true); map(value).remove("message"); }
                reply(request, obj("breakpoints", results));
            }
            case "configurationDone" -> { vm.resume(); reply(request, obj()); }
            case "threads" -> { List<Object> result = new ArrayList<>(); for (ThreadReference thread : vm.allThreads()) result.add(obj("id", threadId(thread), "name", thread.name())); reply(request, obj("threads", result)); }
            case "stackTrace" -> {
                ThreadReference thread = thread(number(args.get("threadId")));
                List<Object> result = new ArrayList<>(); int start = Math.max(0, number(args.get("startFrame"))); int levels = Math.min(200, number(args.get("levels")) == 0 ? 100 : number(args.get("levels")));
                int total = thread.frameCount();
                int count = Math.max(0, Math.min(total - start, levels));
                if (frames.size() + values.size() + count > 32768) throw new IllegalStateException("Inspection limit reached");
                for (StackFrame frame : count == 0 ? List.<StackFrame>of() : thread.frames(start, count)) {
                    int id = nextHandle++; frames.put(id, frame); Location location = frame.location();
                    result.add(obj("id", id, "name", location.declaringType().name() + "." + location.method().name(), "line", Math.max(1, location.lineNumber()), "column", 1, "source", obj("path", sourcePath(location))));
                }
                reply(request, obj("stackFrames", result, "totalFrames", total));
            }
            case "scopes" -> {
                StackFrame frame = frames.get(number(args.get("frameId"))); if (frame == null) throw new IllegalArgumentException("Unknown frame");
                int ref = handle(frame); reply(request, obj("scopes", List.of(obj("name", "Locals", "variablesReference", ref, "expensive", false))));
            }
            case "variables" -> {
                Object scope = values.get(number(args.get("variablesReference"))); List<Object> result = new ArrayList<>();
                if (scope instanceof StackFrame frame) {
                    try {
                        List<LocalVariable> locals = frame.visibleVariables();
                        Map<LocalVariable,Value> snapshot = frame.getValues(locals);
                        for (LocalVariable local : locals) result.add(variable(local.name(), snapshot.get(local)));
                    }
                    catch (AbsentInformationException error) { result.add(obj("name", "<debug info>", "value", "Local variable information absent; compile with debug symbols", "variablesReference", 0)); }
                    if (frame.thisObject() != null) result.add(variable("this", frame.thisObject()));
                } else if (scope instanceof ArrayReference array) {
                    arrayChildren(new ArraySlice(array, 0, array.length()), result);
                } else if (scope instanceof ArraySlice slice) {
                    arrayChildren(slice, result);
                } else if (scope instanceof ObjectReference object) {
                    for (Field field : object.referenceType().allFields().stream().limit(200).toList()) result.add(variable(field.name(), object.getValue(field)));
                }
                reply(request, obj("variables", result));
            }
            case "continue" -> { frames.clear(); values.clear(); vm.resume(); reply(request, obj("allThreadsContinued", true)); }
            case "pause" -> { vm.suspend(); int id = number(args.get("threadId")); if (id == 0) id = threadId(vm.allThreads().get(0)); reply(request, obj()); event("stopped", obj("reason", "pause", "threadId", id, "allThreadsStopped", true)); }
            case "next", "stepIn", "stepOut" -> {
                ThreadReference thread = thread(number(args.get("threadId")));
                for (StepRequest old : new ArrayList<>(vm.eventRequestManager().stepRequests())) if (old.thread().equals(thread)) vm.eventRequestManager().deleteEventRequest(old);
                int depth = command.equals("stepIn") ? StepRequest.STEP_INTO : command.equals("stepOut") ? StepRequest.STEP_OUT : StepRequest.STEP_OVER;
                StepRequest step = vm.eventRequestManager().createStepRequest(thread, StepRequest.STEP_LINE, depth); step.addCountFilter(1); step.setSuspendPolicy(EventRequest.SUSPEND_ALL); step.enable(); frames.clear(); values.clear(); vm.resume(); reply(request, obj());
            }
            case "setExceptionBreakpoints" -> reply(request, obj("breakpoints", List.of()));
            case "disconnect", "terminate" -> { reply(request, obj()); close(); }
            default -> fail(request, "Unsupported JVM debugger request: " + command);
        }
    }
    private static String quote(String value) {
        if (value.indexOf('"') >= 0 || value.indexOf('\n') >= 0 || value.indexOf('\r') >= 0) throw new IllegalArgumentException("Unsupported quoted argument");
        return '"' + value + '"';
    }
    private Object variable(String name, Value value) {
        int ref = 0; String display = String.valueOf(value);
        if (value instanceof StringReference string) display = string.value();
        else if (value instanceof ObjectReference) { ref = handle(value); }
        if (display.length() > 4096) display = display.substring(0, 4096) + "…";
        return obj("name", name, "value", display, "type", value == null ? "null" : value.type().name(), "variablesReference", ref);
    }
    private String sourcePath(Location location) {
        try {
            String relative = location.sourcePath();
            for (String root : sourceRoots) { Path candidate = Paths.get(root).resolve(relative).normalize(); if (candidate.startsWith(Paths.get(root).normalize()) && Files.isRegularFile(candidate)) return candidate.toString(); }
            return relative;
        } catch (AbsentInformationException error) { return ""; }
    }
    private Set<Integer> bind(ReferenceType type, String path, List<Integer> lines) {
        Set<Integer> bound = new HashSet<>();
        try {
            String name = Paths.get(path).getFileName().toString();
            if (!type.sourceNames(null).contains(name)) return bound;
            List<String> sourcePaths = type.sourcePaths(null);
            if (sourcePaths.stream().noneMatch(source -> path.replace('\\', '/').endsWith(source.replace('\\', '/')))) return bound;
            for (int line : lines) for (Location location : type.locationsOfLine(line)) {
                BreakpointRequest request = vm.eventRequestManager().createBreakpointRequest(location); request.putProperty("source", path); request.setSuspendPolicy(EventRequest.SUSPEND_ALL); request.enable(); bound.add(line);
            }
        } catch (AbsentInformationException | ClassNotPreparedException ignored) { }
        return bound;
    }
    private void startEvents() {
        Thread thread = new Thread(() -> {
            try {
                while (!closing) {
                    EventSet events = vm.eventQueue().remove(); boolean stopped = false; boolean started = false;
                    for (Event value : events) {
                        if (value instanceof VMStartEvent) started = true;
                        else if (value instanceof ClassPrepareEvent prepared) {
                            for (var entry : breakpoints.entrySet()) for (int line : bind(prepared.referenceType(), entry.getKey(), entry.getValue())) event("breakpoint", obj("reason", "changed", "breakpoint", obj("id", line, "line", line, "verified", true)));
                        } else if (value instanceof LocatableEvent location) {
                            stopped = true; event("stopped", obj("reason", value instanceof StepEvent ? "step" : "breakpoint", "threadId", threadId(location.thread()), "allThreadsStopped", true));
                        } else if (value instanceof VMDeathEvent || value instanceof VMDisconnectEvent) { event("terminated", obj()); return; }
                    }
                    if (!stopped && !started) events.resume();
                }
            } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
            catch (VMDisconnectedException ignored) { if (!closing) event("terminated", obj()); }
        }, "sxclaw-jdi-events"); thread.setDaemon(true); thread.start();
    }
    private void pump(InputStream stream, String category) {
        Thread thread = new Thread(() -> { try { byte[] bytes = new byte[4096]; for (int count; (count = stream.read(bytes)) >= 0;) event("output", obj("category", category, "output", new String(bytes, 0, count, StandardCharsets.UTF_8))); } catch (IOException ignored) { } }, "sxclaw-jdi-output"); thread.setDaemon(true); thread.start();
    }
    private void close() {
        if (closing) return; closing = true;
        if (vm != null) try { if (attached) vm.dispose(); else vm.exit(0); } catch (VMDisconnectedException ignored) { }
    }

    private static class Json {
        private final String text; private int at;
        Json(String text) { this.text = text; }
        static Object parse(String text) { Json parser = new Json(text); Object result = parser.value(0); parser.space(); if (parser.at != text.length()) throw new IllegalArgumentException("Trailing JSON"); return result; }
        private void space() { while (at < text.length() && Character.isWhitespace(text.charAt(at))) at++; }
        private char take() { if (at >= text.length()) throw new IllegalArgumentException("Truncated JSON"); return text.charAt(at++); }
        private Object value(int depth) {
            if (depth > 32) throw new IllegalArgumentException("JSON nesting"); space(); char c = take();
            if (c == '"') { StringBuilder out = new StringBuilder(); while ((c = take()) != '"') { if (c == '\\') { c = take(); switch (c) { case 'n' -> out.append('\n'); case 'r' -> out.append('\r'); case 't' -> out.append('\t'); case 'b' -> out.append('\b'); case 'f' -> out.append('\f'); case 'u' -> { out.append((char)Integer.parseInt(text.substring(at, at + 4), 16)); at += 4; } default -> out.append(c); } } else out.append(c); } return out.toString(); }
            if (c == '{') { Map<String,Object> out = new LinkedHashMap<>(); space(); if (text.charAt(at) == '}') { at++; return out; } do { String key = (String)value(depth + 1); space(); if (take() != ':') throw new IllegalArgumentException("JSON colon"); out.put(key, value(depth + 1)); space(); c = take(); } while (c == ','); if (c != '}') throw new IllegalArgumentException("JSON object"); return out; }
            if (c == '[') { List<Object> out = new ArrayList<>(); space(); if (text.charAt(at) == ']') { at++; return out; } do { out.add(value(depth + 1)); space(); c = take(); } while (c == ','); if (c != ']') throw new IllegalArgumentException("JSON array"); return out; }
            int start = at - 1; while (at < text.length() && ",]} \r\n\t".indexOf(text.charAt(at)) < 0) at++; String token = text.substring(start, at);
            return switch (token) { case "true" -> true; case "false" -> false; case "null" -> null; default -> Double.valueOf(token); };
        }
        static String write(Object value) {
            if (value == null) return "null";
            if (value instanceof String text) { StringBuilder out = new StringBuilder("\""); for (char c : text.toCharArray()) { switch (c) { case '"' -> out.append("\\\""); case '\\' -> out.append("\\\\"); case '\n' -> out.append("\\n"); case '\r' -> out.append("\\r"); case '\t' -> out.append("\\t"); default -> { if (c < 32) out.append(String.format("\\u%04x", (int)c)); else out.append(c); } } } return out.append('"').toString(); }
            if (value instanceof Map<?,?> map) { List<String> parts = new ArrayList<>(); for (var entry : map.entrySet()) parts.add(write(String.valueOf(entry.getKey())) + ":" + write(entry.getValue())); return "{" + String.join(",", parts) + "}"; }
            if (value instanceof Iterable<?> list) { List<String> parts = new ArrayList<>(); for (Object item : list) parts.add(write(item)); return "[" + String.join(",", parts) + "]"; }
            return String.valueOf(value);
        }
    }
}
