import { cleanFilename, cleanSourcePath, sniffAudioFormat } from "./audio-file";

describe("cleanFilename", () => {
  it("restores UTF-8 names that multer decoded as latin1", () => {
    expect(cleanFilename(Buffer.from("أغنية.mp3", "utf8").toString("latin1"))).toBe("أغنية.mp3");
  });
  it("strips directories and control characters", () => {
    expect(cleanFilename("../../etc/passwd")).toBe("passwd");
    expect(cleanFilename("C:\\Users\\me\\song.wav")).toBe("song.wav");
    expect(cleanFilename("a\u0000b\u001f.wav")).toBe("ab.wav");
  });
  it("never returns an empty or overlong name", () => {
    expect(cleanFilename("   ")).toBe("audio");
    expect(cleanFilename("x".repeat(400))).toHaveLength(255);
  });
});

describe("sniffAudioFormat", () => {
  it("reads the container from content, not the name", () => {
    expect(sniffAudioFormat(Buffer.from("RIFF\0\0\0\0WAVE", "latin1"))).toBe("wav");
    expect(sniffAudioFormat(Buffer.from("ID3\x04", "latin1"))).toBe("mp3");
    expect(sniffAudioFormat(Buffer.from([0xff, 0xfb, 0x90]))).toBe("mp3");
    expect(sniffAudioFormat(Buffer.from("%PDF-1.7"))).toBeNull();
  });
});

describe("cleanSourcePath", () => {
  it("keeps the folders inside the picked folder, with forward slashes", () => {
    expect(cleanSourcePath("Album\\CD 1/أغنية.mp3")).toBe("Album/CD 1/أغنية.mp3");
  });
  it("can't climb out of the folder, be absolute or add lines to an exported playlist", () => {
    expect(cleanSourcePath("../../etc/passwd")).toBe("etc/passwd");
    expect(cleanSourcePath("C:\\Music\\a.mp3")).toBe("Music/a.mp3");
    expect(cleanSourcePath("a\n#EXTINF.mp3")).toBe("a#EXTINF.mp3");
    expect(cleanSourcePath("../")).toBeNull();
    expect(cleanSourcePath("x".repeat(1025))).toBeNull();
  });
});
