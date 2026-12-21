# 구글 방식 시험

- 시험 시트: lost-webtoons-시험 (1biG3jn53FAmcgNWzjD9NHbVB21VZwVODTeKOh96ip1c)
- 시험 썸네일 폴더: lost-webtoons-시험-썸네일65 (1RH5hAM9XCs_14RYl-OGi03jlaHlD5Znb), 65장, 링크 있는 누구나 보기
- 이미지 주소: https://drive.google.com/thumbnail?id={파일ID}&sz=w400

## Apps Script 배포 (사용자 직접)
1. 시험 시트 열기 → 확장 프로그램 → Apps Script
2. Code.gs 내용을 붙여넣기, 프로젝트 설정에서 appsscript.json 표시 후 내용 교체
3. 배포 → 새 배포 → 웹 앱 → 실행: 나, 액세스: 모든 사용자 → 배포, 권한 승인
4. 웹 앱 URL을 config.js API_BASE에 넣기
주의: 응답에 CORS 헤더를 붙일 수 없어 조회는 JSONP(callback), 등록은 text/plain 본문으로 preflight 회피.
