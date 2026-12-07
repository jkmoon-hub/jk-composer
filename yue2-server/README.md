# YuE2 서버 작업 안내 (RunPod)

곡을 모아서 **서버를 한 번 켜서 한꺼번에 만들고, 결과를 받은 뒤 바로 정지**하는 방식입니다 (켜 둔 시간만큼 과금: 4090 약 $0.90/시간).
서버를 **정지하면 데이터가 전부 삭제**되니, 결과를 받아서 확인한 **뒤에** 정지하세요.

## 처음 한 번: 서버 시험 (본 작업 전에)
아직 실제 서버에서 확인하지 못한 것(설치, YuE2 호출 인자, 모델 재사용, cot full↔melody 차이)을 **짧은 시험곡 3개(약 23초 분량)** 로 한 번에 확인합니다.
```bash
node tools/yue2-smoke.mjs            # 가을곡 앞 8마디 → yue2-jobs/yue2_job_….zip (요청 3개: full · melody · free)
```
그다음은 아래 "서버에서" 순서 그대로 (`run_all.sh` 가 점검 `probe.json` 도 같이 만들어 결과 zip 에 담아요). 받아서 `node tools/yue2-import.mjs` 로 푼 뒤 **이 순서로 확인**하세요:
1. `yue2-out/probe.json` — `status: ok`, `run_batch_args_check.missing_in_signature` 가 비어 있고, GPU 가 24GB·bf16 인지.
2. `yue2-out/summary.txt` — 3곡 모두 OK 인지, 곡당 시간(첫 곡 뒤에 더 빨라지면 모델 재사용이 된 것), GPU 최대 메모리(지난번 약 11GB).
3. `yue2-out/smoke/full/audio.flac` ↔ `smoke/melody/audio.flac` 을 들어 보고 어느 쪽이 멜로디(악보)를 더 잘 지키는지, `smoke/free` 는 멜로디가 달라지는지.
4. 각 폴더의 `score.abc`(YuE2가 저장한 악보)가 입력한 악보와 같은지.
문제가 나면 화면의 오류 메시지나 `yue2-out/…/run.log` 를 그대로 알려 주세요.

## 이 PC에서 (준비)

```bash
# 1) 곡마다 편곡 3종 요청 만들기 → yue2-queue/<곡>/{noarr,rearr,free}/
node tools/yue2-requests.mjs songs/가을_품에_안기듯_v3.json --id autumn_v3 --mood "warm and nostalgic autumn mood"
#    (곡을 여러 개 쌓으려면 곡마다 한 번씩 실행. 악보를 주는 요청은 기본 cot=melody, 악보 없는 완전자유는 full. 모두 바꾸려면 --cot full)

# 2) 서버에 올릴 묶음(zip) 하나 만들기 → yue2-jobs/yue2_job_날짜-시각.zip
node tools/yue2-job.mjs
```

## 서버에서

1. RunPod 에서 서버를 켭니다 (RTX 4090, 템플릿 PyTorch 2.8.0 / CUDA 12.8.1 / Ubuntu 24.04 — 지난번과 같게). 24GB NVIDIA GPU가 필요해요.
2. Jupyter 에 접속해서 `yue2_job_….zip` 을 올립니다 (`/workspace` 에).
3. 터미널을 열고:
   ```bash
   cd /workspace
   python -m zipfile -e yue2_job_*.zip .      # unzip 이 없어도 되는 방법
   bash yue2-server/run_all.sh
   ```
   `run_all.sh` 는 **설치(처음 한 번) → 일괄 생성 → 결과 묶기**를 차례로 합니다. 곡이 일부 실패해도 결과 묶기까지 진행해요.
   - 설치: `huggingface-hub==0.36.2` → `yue2_infer-0.1.5` wheel 설치 → 알려진 충돌(torchvision/torchaudio) 정리. 이미 설치돼 있으면 건너뜁니다.
   - 첫 곡을 만들 때 모델 가중치(약 7.8GB)를 자동으로 내려받아요 (서버를 새로 켜면 매번).
   - 곡 하나가 실패(메모리 부족 등)해도 오류를 기록하고 다음 곡으로 넘어갑니다.
4. 끝나면 `/workspace/yue2_out_날짜-시각.zip` 이 만들어집니다. **크롬 주소창에** Jupyter 주소 뒤에 아래를 붙여 직접 열면 다운로드돼요 (지난번 확인한 방법. JS로 만든 링크 클릭은 안 받아짐):
   ```
   <Jupyter 주소>/files/workspace/yue2_out_날짜-시각.zip?download=1
   ```
5. **받은 파일이 열리는지 확인(아래 "이 PC에서")한 뒤에** 서버를 정지합니다.

일부만 다시 돌리고 싶을 때: `bash yue2-server/run_all.sh --only noarr` (경로에 이 글자가 들어간 요청만), `--skip-done` (이미 성공한 곡은 건너뜀).

## 이 PC에서 (결과 가져오기)

```bash
node tools/yue2-import.mjs 받은파일.zip       # → yue2-out/<곡>/<편곡>/ 에 풀고 성공·실패 요약을 보여 줌
```
각 폴더에는 `audio.flac`(들어 볼 소리), `score.abc`(YuE2가 쓴 악보), `result.json`, `status.json`(성공/실패·시간·경고), `run.log`(진행 기록)가 있습니다.
받다가 끊긴 파일은 가져올 때 "손상됐어요"라고 알려 줍니다.

## 결과 해석
- `status.json` 의 `warnings` 에 **truncated(잘림)** 이 있으면 곡이 너무 길어 악보나 소리 계획이 중간에 잘렸다는 뜻이에요. 그 곡은 짧게 나눠서 다시 만드세요.
- 소리의 좋고 나쁨은 직접 들어 보고 판단해야 해요 (이 스크립트는 만들어 주기만 하고 음질을 평가하지 않습니다).

## 시험해 보기 (서버 없이)
`python yue2-server/run_batch.py --queue <queue> --out <out> --dry-run` 은 GPU/YuE2 없이 가짜 결과로 흐름만 시험합니다 (스타일에 `FAIL` 이 있으면 일부러 실패). 전체 흐름 시험: `node tools/test-yue2-flow.mjs`.

## 라이선스 주의
YuE2 가중치는 CC BY-NC 4.0 + **개인 창작자 허용**입니다. 개인 자격으로는 만든 곡을 게시·수익화해도 되지만(출처 표기는 권장, 의무 아님), 회사의 상업적 사용은 저자와 별도 라이선스가 필요해요 (자세한 내용은 `yue2-test/YUE2_연동_계획.md` §2).
