# RPLab 관리 서버

## [로컬 실행](http://127.0.0.1:4180/studio/rp-7k42)

```zsh
npm ci
npm run studio:build
read -rs 'password?비밀번호 16~256자 '
export STUDIO_HASH="$(printf '%s' "$password" | node server/password.ts)"
unset password
STUDIO_EMAIL=editor@example.org STUDIO_PUBLISH=local npm run studio:start
```

## 설치

Ubuntu 24.04 전용 서버에서 TCP 80과 443을 허용하고 4180은 외부에 열지 않는다.

```bash
git clone -b develop https://github.com/RPLab-sg/rplab-sg.github.io.git rplab-ops
cd rplab-ops
read -rp '공인 IPv4 입력 ' SERVER_IP
sudo ./scripts/setup-server.sh "$SERVER_IP"
sudo /opt/rplab/bin/deploy.sh develop
sudo grep '^STUDIO_ENTRY=' /etc/rplab/studio.env
```

로그인 주소는 `https://서버IP`에 출력된 경로를 붙인다.

## 운영

`local`에서 먼저 `main`을 배포한다. GitHub App 권한은 이 저장소의 Contents 읽기와 쓰기, Actions 읽기로 제한한다.

```bash
sudo /opt/rplab/bin/deploy.sh
sudo install -o root -g rplab -m 0640 /안전한/경로/github-app.pem /etc/rplab/github-app.pem
sudoedit /etc/rplab/studio.env
```

`APP_ID`, `INSTALLATION_ID`, `STUDIO_PUBLISH=github-main` 설정 후 재배포하면 게시 시 `main`에 커밋된다.

- 배포 `sudo /opt/rplab/bin/deploy.sh`
- 프로그램만 롤백 `sudo /opt/rplab/bin/rollback.sh`
- 로그 `sudo journalctl -u rplab-studio -n 50`
