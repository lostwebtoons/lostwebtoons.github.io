# Apps Script 백엔드

시트·폴더 ID는 코드에 없다. 스크립트 속성에 SHEET_ID, FOLDER_ID, ADMIN_TOKEN을 넣는다.
이미지 주소: https://drive.google.com/thumbnail?id={파일ID}&sz=w400

## 배포 (사용자 직접)
1. 시트 열기 → 확장 프로그램 → Apps Script
2. Code.gs 붙여넣기, 프로젝트 설정에서 스크립트 속성 입력
3. 배포 → 배포 관리 → 기존 배포 편집 → 새 버전 → 배포, 권한 승인
4. installStatusEditTrigger를 한 번 실행해 상태 변경 트리거 생성
주의: 조회는 JSONP(callback), 등록은 text/plain 본문으로 preflight 회피.
