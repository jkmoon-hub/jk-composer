// 작은 신호처리 도우미 (Node): 음원 읽기(ffmpeg), FFT, 한 칸 창 스펙트럼.
import { execFileSync } from 'node:child_process';

/** 음원 → 모노 Float32 (ffmpeg 로 sr 로 변환). 돌려주는 값: { pcm, sr, seconds } */
export function readAudio(file, sr) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(sr), '-f', 's16le', '-'], { maxBuffer: 1 << 29 });
  const pcm = new Float32Array(raw.length >> 1);
  for (let i = 0; i < pcm.length; i++) pcm[i] = raw.readInt16LE(i * 2) / 32768;
  return { pcm, sr, seconds: pcm.length / sr };
}

/** 제자리 FFT (길이는 2의 거듭제곱) */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

export const median = (arr) => { const a = Float64Array.from(arr).sort(); return a[a.length >> 1]; };
