# RPLab 관리자 서버 운영 가이드

## [로컬 실행](http://127.0.0.1:4180/studio/rp-7k42)

```zsh
npm ci
npm run studio:build
read -rs 'password?비밀번호 16~256자 '
export STUDIO_HASH="$(printf '%s' "$password" | node server/password.ts)"
unset password
STUDIO_EMAIL=editor@example.org STUDIO_PUBLISH=local npm run studio:start
```

## 개발 버전 배포

Docker Compose v2.24 이상을 사용한다. 최초 설치 시 `/srv/rplab`이 없으면 서버 관리자가 생성한다.

```bash
sudo install -d -m 0750 -o deploy -g "$(id -gn deploy)" /srv/rplab
```

변경 사항을 `develop`에 푸시하고 관리자 도메인을 정한 뒤 `deploy` 계정으로 실행한다.

```bash
git clone -b develop https://github.com/RPLab-sg/rplab-sg.github.io.git /srv/rplab/app
cd /srv/rplab/app
read -rp '관리자 도메인 ' DOMAIN
./scripts/setup-server.sh "$DOMAIN"
./scripts/deploy.sh develop
grep '^STUDIO_ENTRY=' /srv/rplab/data/studio.env
```

`/srv/rplab/data/`에 설정 파일 `studio.env`와 SQLite 데이터 `storage/`를 보관한다. 기본 `local` 모드에서는 GitHub에 쓰지 않는다.

## Edge 연결

외부 접속은 운영 승인 후 공용 Edge를 연결해야 가능하다.

1. 전용 도메인 DNS를 설정하고 `edge_nginx`에 외부망 `rplab-proxy-network`를 추가한다. Compose 변경은 Nginx 리로드만으로 적용되지 않는다.
2. `nginx/edge.conf.example`의 `SITE_DOMAIN`을 교체한다. HTTP 블록부터 적용하고 공용 Certbot으로 최초 발급 후 HTTPS를 적용한다.
3. 모니터링에 `rplab`, `/healthz`, 로그인 로그 경로 `/studio`, 컨테이너 `rplab-nginx-1`과 `rplab-studio-1`을 등록한다.
4. HTTPS `/healthz` 응답이 `ok`이면 `touch /srv/rplab/data/edge-ready`로 이후 배포의 Edge 검사를 켠다.

## 운영 전환과 복구

Docker 구성을 `main`에 병합한 뒤 `local` 모드에서 `./scripts/deploy.sh main`으로 확인한다.

GitHub App 키를 `/srv/rplab/data/github-app.pem`에 `deploy` 소유, 권한 `600`으로 설치한다. `studio.env`에 `APP_ID`, `INSTALLATION_ID`, `STUDIO_PUBLISH=github-main`을 설정하고 재배포하면 게시 시 `main`에 커밋된다.

- 배포 `./scripts/deploy.sh`
- 이전 이미지와 Compose 설정 복구 `./scripts/rollback.sh`

롤백은 SQLite, 인증 정보, GitHub 콘텐츠를 유지한다. 현재와 직전 이미지 및 `releases/`는 보존한다.
