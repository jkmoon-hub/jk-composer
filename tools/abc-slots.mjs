// ABC 악보 → 가수 파트의 마디별 음절 슬롯 수 (곡 파일 없이 가사를 붙일 때). 파서는 앱과 같은 app/js/abcnotes.js 를 쓴다.
//   abcSlots(text) → { barUnits, bars, tempo, sections:[{name, start(1부터), bars, slots}], slots:[전체 마디별 음 수], notes:[{s,du,p}] }
// 규칙은 abc.js 의 slotCounts 와 같다: 붙임줄(-)로 이어진 뒤의 음은 새 음절이 아니고, 마디를 넘는 음은 시작한 마디에서 한 번만 센다.
import { parseAbc } from '../app/js/abcnotes.js';

export function abcSlots(text) {
  const a = parseAbc(text);
  return { barUnits: a.barUnits, bars: a.bars, tempo: a.bpm, sections: a.sections, slots: a.slots, notes: a.voices.Vocal || [] };
}
