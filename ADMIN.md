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

기존 설치는 아래 도메인 이전 절차를 따른다. 앱은 Docker Compose v2.24 이상을 사용한다. 최초 설치 시 `/srv/rplab`이 없으면 서버 관리자가 생성한다.

```bash
sudo install -d -m 0750 -o deploy -g "$(id -gn deploy)" /srv/rplab
```

변경 사항을 `develop`에 푸시한 후 `deploy` 계정으로 실행한다.

```bash
git clone -b develop https://github.com/RPLab-sg/rplab-sg.github.io.git /srv/rplab/app
cd /srv/rplab/app
read -rp '공인 IPv4 주소 ' IP
./scripts/setup-server.sh "$IP"
./scripts/deploy.sh develop
grep '^STUDIO_ENTRY=' /srv/rplab/data/studio.env
```

`/srv/rplab/data/`에 설정 파일 `studio.env`와 SQLite 데이터 `storage/`를 보관한다. 기본 `local` 모드에서는 GitHub에 쓰지 않는다.

## 기존 도메인에서 이전

신규 설치는 건너뛴다. 기존 설치는 두 경로를 지원하는 버전을 먼저 배포한다. 운영 모드에서는 해당 버전을 main에 반영한 뒤 아래 develop을 main으로 바꾼다.

```bash
./scripts/deploy.sh develop
read -rp '공인 IPv4 주소 ' IP
./scripts/migrate-origin.sh "$IP"
./scripts/deploy.sh develop
grep '^STUDIO_ENTRY=' /srv/rplab/data/studio.env
```

기존 주소와 로그인 경로는 /srv/rplab/data/origin-backup에 보관한다. 계정, 게시 설정, 데이터는 유지한다. 기존 RPLab 도메인 프록시가 있다면 별도 승인 후 해당 설정만 백업하고 해제한다.

## 공인 IP 연결

승인 후 server-infra 변경을 main에 먼저 반영한다. 운영 설정과 차이를 점검하고 Infrastructure Deploy로 새 배포 스크립트와 모니터링을 설치한다. 타 서비스의 443 설정이 추가로 있으면 중단한다.

별도 server-infra 작업 사본에서 실행한다. 사전 검사로 Docker Engine API 1.48 이상, CLI와 Compose의 게이트웨이 우선순위 지원, Certbot 5.4 이상과 ACME 계정을 확인한다.

```bash
IP=$(sed -n 's|^STUDIO_ORIGIN=https://||p' /srv/rplab/data/studio.env)
bash scripts/rplab-preflight.sh "$IP"
bash scripts/deploy.sh http "$IP"
```

외부에서 IP의 80번 포트로 /.well-known/acme-challenge/ 경로가 Edge에 도달하는지 확인한다. 네트워크 연결 명령은 최초 한 번만 실행한다.

```bash
docker exec edge_certbot certbot certonly --webroot -w /var/www/certbot \
  --cert-name rplab-ip --preferred-profile shortlived --ip-address "$IP" --non-interactive
docker network connect --gw-priority -1 rplab-proxy-network edge_nginx
bash scripts/deploy.sh https "$IP"
docker exec edge_certbot certbot renew --cert-name rplab-ip --dry-run
bash scripts/verify.sh
```

로그인은 `https://공인IP/admin-무작위값`을 사용한다. 갱신을 위해 80번 인증 경로를 유지한다. HTTPS 활성화 시 Edge 검사가 켜지며 인증서 잔여 시간이 36시간 미만이거나 실제 제공 인증서가 다르면 경고한다. Edge 재생성 시 `docker-compose.rplab.yml`을 함께 사용한다.

## IP 중단과 도메인 복구

- 임시 중단은 `bash scripts/deploy.sh off`로 한다. 관리자 TLS 차단을 확인하고 갱신 대상이 있으면 인증용 HTTP 경로와 인증서 감시만 유지한다. 재개는 `bash scripts/deploy.sh https "$IP"`로 한다.
- 영구 해제는 중단 결과가 `http`일 때만 별도 승인 후 `bash scripts/deploy.sh retire "$IP"`로 한다. 단일 IP와 Nginx 참조 여부를 확인하고 `rplab-ip` 인증서를 삭제한다. 다시 사용하려면 재발급해야 한다. 결과가 이미 `off`이면 생략한다.
- 도메인 복구 시 IP 영구 해제 후 기존 RPLab 프록시를 복원한다. 앱에서 `./scripts/migrate-origin.sh --restore`를 실행하고 같은 브랜치를 재배포한다. 배포 기록 저장과 도메인 HTTPS 검증이 모두 성공해야 주소 백업이 정리된다.

## 운영 전환과 복구

Docker 구성을 `main`에 병합한 뒤 /srv/rplab/app의 `local` 모드에서 `./scripts/deploy.sh main`으로 확인한다.

GitHub App 키를 `/srv/rplab/data/github-app.pem`에 `deploy` 소유, 권한 `600`으로 설치한다. `studio.env`에 `APP_ID`, `INSTALLATION_ID`, `STUDIO_PUBLISH=github-main`을 설정하고 재배포하면 게시 시 `main`에 커밋된다.

- 배포 `./scripts/deploy.sh`
- 이전 이미지와 Compose 설정 복구 `./scripts/rollback.sh`

롤백은 SQLite, 인증 정보, GitHub 콘텐츠를 유지한다. 현재와 직전 이미지 및 `releases/`는 보존한다.
