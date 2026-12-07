# YuE2 서버 작업 자동화 순서 (2026-11-07 실제로 해서 통과한 방법)

Claude(Chrome 연결 확장)가 사용자의 로그인된 RunPod 화면을 직접 조작해서 **서버 켜기 → 올리기 → 설치 → 생성 → 받기 → 정지**를 했다. 다음에 같은 일을 시킬 때 이 순서를 따른다. (비용이 드는 단계는 매번 사용자 승인을 먼저 받는다.)

1. **승인 받기**: GPU·시간당 요금($0.89~0.90/시간)·"끝나면 바로 정지"를 알리고 확인받는다.
2. **서버 만들기** (`https://console.runpod.io/deploy`): 기본 템플릿이 `PyTorch 2.8.0 / CUDA 12.8.1 / Ubuntu 24.04` 이고, GPU 목록에서 **RTX 4090** 카드를 클릭한 뒤 아래 요약에 `1x RTX 4090 · $0.90/hr · 디스크 50GB` 가 보이는지 확인하고 Deploy Pod.
   - ⚠ **정지했던 서버는 다시 켜지지 않을 수 있다** ("Your Pod's GPUs are no longer available" — 다른 사람이 GPU를 가져감). 그러면 새로 만든다(위 방법). 정지한 서버를 남겨 둬도 소용없으니 쓸모없는 서버는 정리해도 된다.
3. **Jupyter 열기**: 서버 상세 → Connect 탭 → `Port 8888 → Jupyter Lab` 이 **Ready** 가 될 때까지(약 1분) 기다렸다가 그 링크를 클릭. 주소를 직접 치면 토큰을 물어보므로, **콘솔의 링크(토큰 포함)** 를 눌러야 한다. 주소 형식: `https://<서버ID>-8888.proxy.runpod.net`
4. **zip 올리기**: Jupyter의 올리기 버튼은 쓸 수 없다(파일 선택 창을 못 건드림). 대신 Jupyter 페이지에 `<input type=file>` 을 JS로 만들어 붙이고, Chrome 확장의 `file_upload` 로 파일을 넣은 뒤, 페이지의 JS가 `PUT /api/contents/workspace/<파일명>` (JSON, `format:'base64'`, `X-XSRFToken` 헤더)으로 저장한다. 올린 뒤 `GET /api/contents/workspace` 의 `size` 가 로컬 파일 크기와 같은지 확인한다. (※ base64 문자열을 사람이 옮겨 적으면 깨진다 — 반드시 file_upload 를 쓸 것)
5. **실행**: Jupyter 런처의 Terminal 을 열고(클릭) 입력창을 클릭한 뒤 한 줄로 입력:
   `cd /workspace && python -m zipfile -e <zip> . && (nohup bash yue2-server/run_all.sh > /workspace/run_all.log 2>&1 &)`
   → 백그라운드로 돌고, 로그는 `GET /api/contents/workspace/run_all.log?content=1&type=file` 를 주기적으로 읽어 진행을 본다 (한 번에 40초 넘게 기다리는 JS는 시간 초과로 끊기니 짧게 나눠서 읽는다).
6. **받기**: 끝나면 `yue2_out_*.zip` 이 생긴다. 새 탭에서 `https://<서버ID>-8888.proxy.runpod.net/files/workspace/<이름>?download=1` 을 열면 PC의 다운로드 폴더에 저장된다. 크기가 서버와 같은지 확인.
7. **확인 후 정지**: `node tools/yue2-import.mjs <받은 zip>` 으로 풀어서 CRC 검사를 통과하는지 본 뒤, 서버 상세의 **Stop → Stop Pod**(데이터 전부 삭제 경고가 뜸) 을 눌러 `$0.00/hr` 가 됐는지 목록에서 확인.
8. 열어 둔 탭을 닫는다.
