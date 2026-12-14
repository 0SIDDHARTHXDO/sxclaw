// Runs using the local JDK, in a separate process. Only the manifest and
// launcher from our no-permissions preview are kept. No app manifest,
// services, receivers, providers or signing keys are imported. With explicit
// consent, only project libraries matching one emulator ABI are included.
// The user explicitly approves running project view constructors on the AVD.
export const packageSource = String.raw`
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.zip.*;

class LayoutPackage {
  static long remaining = 256L * 1024 * 1024;
  static void copy(ZipFile source, ZipEntry entry, String name, ZipOutputStream target) throws IOException {
    if (entry == null || entry.getSize() < 0 || entry.getSize() > remaining)
      throw new IOException("Missing or oversized resource in debug APK.");
    ZipEntry out = new ZipEntry(name);
    out.setMethod(ZipEntry.STORED);
    out.setSize(entry.getSize());
    out.setCrc(entry.getCrc());
    target.putNextEntry(out);
    byte[] bytes = new byte[32768];
    try (InputStream stream = source.getInputStream(entry)) {
      for (int n; (n = stream.read(bytes)) != -1;) {
        remaining -= n;
        if (remaining < 0) throw new IOException("Preview contents exceeded 256 MiB.");
        target.write(bytes,0,n);
      }
    }
    target.closeEntry();
  }
  static void nativeLibraries(ZipFile app, String supported, ZipOutputStream out) throws IOException {
    if (supported.equals("-")) return;
    Map<String,Integer> machines = Map.of("x86",3,"x86_64",62,"armeabi-v7a",40,"arm64-v8a",183,"riscv64",243);
    Map<String,List<ZipEntry>> groups = new HashMap<>();
    for (ZipEntry entry : Collections.list(app.entries())) {
      String path = entry.getName();
      if (entry.isDirectory() || !path.startsWith("lib/") || !path.endsWith(".so")) continue;
      String[] parts = path.split("/");
      if (parts.length != 3 || !machines.containsKey(parts[1]) ||
          !parts[2].matches("lib[a-zA-Z0-9_+.-]{1,190}[.]so")) continue;
      groups.computeIfAbsent(parts[1],a -> new ArrayList<>()).add(entry);
    }
    if (groups.isEmpty()) throw new IOException("No conventional JNI libraries in this APK. Check jniLibs or turn off native libraries.");
    for (String abi : supported.split(",")) {
      if (!groups.containsKey(abi)) continue;
      for (ZipEntry entry : groups.get(abi)) {
        try (InputStream stream = app.getInputStream(entry)) {
          byte[] h = stream.readNBytes(20);
          if (h.length!=20 || h[0]!=127 || h[1]!='E' || h[2]!='L' || h[3]!='F' ||
              h[4]!=(abi.contains("64") ? 2 : 1) || h[5]!=1 || h[16]!=3 || h[17]!=0 ||
              (h[18]&255)!=machines.get(abi) || h[19]!=0)
            throw new IOException("Invalid ELF shared library for "+abi+": "+entry.getName());
        }
        copy(app,entry,entry.getName(),out);
      }
      return;
    }
    throw new IOException("ABI mismatch. Build a debug APK for "+supported+" or start an emulator matching "+groups.keySet());
  }
  public static void main(String[] args) throws Exception {
    try (ZipFile stub = new ZipFile(args[0]); ZipFile app = new ZipFile(args[1]);
         ZipFile edited = args.length > 4 ? new ZipFile(args[4]) : null;
         ZipOutputStream out = new ZipOutputStream(new BufferedOutputStream(Files.newOutputStream(Path.of(args[2]))))) {
      if (app.size() > 30000) throw new IOException("Too many entries in the debug APK.");
      copy(stub,stub.getEntry("AndroidManifest.xml"),"AndroidManifest.xml",out);
      copy(stub,stub.getEntry("classes.dex"),"classes.dex",out);
      copy(app,app.getEntry("resources.arsc"),"resources.arsc",out);
      nativeLibraries(app,args[3],out);
      int dex = 1;
      int replaced = 0;
      for (ZipEntry entry : Collections.list(app.entries())) {
        String name = entry.getName();
        if (entry.isDirectory()) continue;
        if (name.matches("classes[0-9]*[.]dex")) {
          if (++dex > 64) throw new IOException("Too many DEX files.");
          copy(app,entry,"classes" + dex + ".dex",out);
        } else if (name.startsWith("res/") || name.startsWith("assets/")) {
          if (name.contains("\\") || name.contains("/../") || name.contains("/./") || name.contains("//"))
            throw new IOException("Unexpected resource path.");
          if (edited != null && name.matches("res/layout(-[^/]+)?/"+args[5]+"[.]xml")) {
            copy(edited,edited.getEntry("res/layout/"+args[5]+".xml"),name,out);
            replaced++;
          } else copy(app,entry,name,out);
        }
      }
      if (edited != null && replaced == 0)
        throw new IOException("No matching XML inside the APK. Rebuild a non-optimized debug APK with this layout.");
    }
  }
}
`
