# 맥북 에어에서 서버 돌리기

화면은 GitHub Pages(`https://haveeverneverbeen.github.io/muse/`), 서버는 맥북 에어에서 돕니다.
공개 포트(3000)만 터널로 바깥에 열고, 관리자 포트(3001)는 맥북 안에서만 엽니다.

## 1. Node 설치, 내려받기, 실행

1. https://nodejs.org 에서 LTS 버전을 설치합니다. (또는 `brew install node`)
2. 터미널에서:

```bash
git clone https://github.com/haveeverneverbeen/muse.git
cd muse/lost-webtoons
npm install
ADMIN_TOKEN='긴-무작위-문자열' npm start
```

3. 확인: 공개 `http://localhost:3000/api/works`, 관리자 `http://127.0.0.1:3001/admin.html`
   관리자 토큰은 저장소·README에 적지 말고, 아래 launchd 파일에만 넣습니다.

환경변수: `PORT`(기본 3000), `ADMIN_PORT`(기본 3001), `ADMIN_TOKEN`(필수),
`ALLOWED_ORIGIN`(기본 `https://haveeverneverbeen.github.io`), `DATA_DIR`(기본 `./data`).

## 2. 자동 실행·자동 재시작 (launchd)

`~/Library/LaunchAgents/com.lostwebtoons.server.plist` 파일을 만듭니다.
경로(`/Users/사용자이름/...`)와 토큰을 바꿉니다. `node` 경로는 `which node`로 확인합니다.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.lostwebtoons.server</string>
  <key>ProgramArguments</key><array>
    <string>/usr/local/bin/node</string>
    <string>/Users/사용자이름/muse/lost-webtoons/server.js</string>
  </array>
  <key>WorkingDirectory</key><string>/Users/사용자이름/muse/lost-webtoons</string>
  <key>EnvironmentVariables</key><dict>
    <key>ADMIN_TOKEN</key><string>긴-무작위-문자열</string>
    <key>PORT</key><string>3000</string>
    <key>ADMIN_PORT</key><string>3001</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/Users/사용자이름/Library/Logs/lost-webtoons.log</string>
  <key>StandardErrorPath</key><string>/Users/사용자이름/Library/Logs/lost-webtoons.err.log</string>
</dict></plist>
```

```bash
launchctl load ~/Library/LaunchAgents/com.lostwebtoons.server.plist   # 시작
launchctl unload ~/Library/LaunchAgents/com.lostwebtoons.server.plist # 중지
```

`RunAtLoad`가 로그인 때 자동 실행, `KeepAlive`가 죽으면 자동 재시작입니다.
재부팅 뒤 로그인 없이 돌리려면 `/Library/LaunchDaemons/`에 넣고 소유자를 root로 해야 합니다(아래 별도 계정 참고).

## 3. 잠자기 방지

```bash
sudo pmset -a sleep 0 disksleep 0   # 시스템 잠자기 끄기 (화면 잠자기는 따로 둬도 됨)
pmset -g                            # 확인
```

시스템 설정 > 배터리/전원 어댑터에서 "디스플레이가 꺼져 있을 때 자동으로 잠자기 방지"도 켭니다.
덮개를 닫으면 잠자므로 열어 두거나 외장 모니터·전원 연결 상태에서 클램셸 모드로 씁니다.

## 4. 터널 (공개 포트 3000만 연결)

| | Cloudflare Tunnel | ngrok |
|---|---|---|
| 요금 | 무료 | 무료 플랜 있음. Hobbyist 월 $10(연납 $96) |
| 고정 주소 | Cloudflare에 둔 본인 도메인이 있어야 고정 주소(예: `api.example.com`) 가능. 도메인 없으면 임시 주소만 | 무료 플랜도 고정 dev 도메인 1개 제공 |
| 제한 | 사실상 없음 | 무료: 월 20,000요청, 1GB |
| 주의 | 도메인 등록·이전 필요(연 1만 원대부터) | 무료 주소는 브라우저 경고 페이지가 뜰 수 있어 이미지·fetch에 걸릴 수 있음 |

- 도메인이 있거나 살 생각이 있으면 Cloudflare Tunnel이 낫습니다.
- 당장 무료로 고정 주소가 필요하면 ngrok이지만, 경고 페이지 때문에 공개 화면에서 이미지가 안 뜰 수 있어 먼저 시험해 보세요.

Cloudflare 예시:

```bash
brew install cloudflared
cloudflared tunnel login
cloudflared tunnel create lost-webtoons
cloudflared tunnel route dns lost-webtoons api.본인도메인
cloudflared tunnel run --url http://localhost:3000 lost-webtoons
```

터널도 launchd로 등록해 재시작 때 같이 살아나게 합니다(`cloudflared service install` 참고).
**터널은 공개 포트 3000에만 연결합니다. 3001은 절대 연결하지 않습니다.**

## 5. 화면과 서버 연결

`public/config.js`의 주소를 터널 주소로 바꿔 커밋합니다.

```js
window.API_BASE = 'https://api.본인도메인'; // 끝에 / 없음
```

커밋·푸시하면 GitHub Pages가 다시 게시됩니다.
저장소 설정에서 Pages 소스를 "GitHub Actions"로 바꿔 둡니다
(Settings > Pages > Build and deployment > Source: GitHub Actions).
워크플로 파일은 저장소 루트 `.github/workflows/pages.yml`에 있어야 합니다.

## 6. data/ 매일 백업

`~/Library/LaunchAgents/com.lostwebtoons.backup.plist`에 매일 새벽 실행을 겁니다.
핵심은 아래 명령 하나입니다. 날짜별 폴더로 복사하고 30일 지난 것은 지웁니다.

```bash
rsync -a ~/muse/lost-webtoons/data/ ~/Backups/lost-webtoons/$(date +%F)/
find ~/Backups/lost-webtoons -maxdepth 1 -type d -mtime +30 -exec rm -rf {} +
```

plist의 `StartCalendarInterval`(Hour 4, Minute 0)과 `ProgramArguments`(`/bin/bash`, `-c`, 위 명령)로 등록합니다.
백업 폴더를 iCloud Drive나 외장 디스크에 두면 맥북이 고장 나도 남습니다.
SQLite는 WAL 모드라 복사 시점에 `archive.db-wal`까지 같이 복사되는 rsync 방식이면 됩니다.

## 7. 별도 사용자 계정에서 돌리기

1. 시스템 설정 > 사용자 및 그룹에서 표준 사용자 `lostwebtoons`를 만듭니다(관리자 아님).
2. 코드를 그 계정 홈에 둡니다: `sudo -u lostwebtoons git clone ...` 또는 폴더를 옮기고 `sudo chown -R lostwebtoons 폴더`.
3. launchd plist를 `/Library/LaunchDaemons/com.lostwebtoons.server.plist`에 넣고
   `<key>UserName</key><string>lostwebtoons</string>`를 추가합니다. 소유자는 root:wheel, 권한 644.
4. `sudo launchctl load /Library/LaunchDaemons/com.lostwebtoons.server.plist`
   이렇게 하면 로그인 없이 부팅 때부터 그 계정으로 돕니다.
5. 토큰이 든 plist는 그 계정과 root만 읽게 권한을 좁힙니다.

## 확인 목록

- [ ] GitHub Pages 주소에서 격자·검색·등록·복귀 제보 동작
- [ ] 바깥에서 터널 주소 `/api/admin/queue` 접근 시 404
- [ ] 맥북 재시작 뒤 서버·터널 자동 복구, 데이터 유지
