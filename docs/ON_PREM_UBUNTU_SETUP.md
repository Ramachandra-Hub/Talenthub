# Talenthub — on-prem Ubuntu server (from scratch, fresh start)

Target: **Ubuntu Server 24.04 LTS**, fresh install, nothing else on it.
Result: app + PostgreSQL + code runner (+ optional file storage) all on your own server.

**Fresh start:** the database starts **empty** — no data is copied from AWS, and you never need to touch RDS.
You create the first admin account yourself, then add students, questions and exams from the admin dashboard.

| Today (AWS / Vercel) | On-prem replacement |
|---|---|
| Vercel hosting | Node.js 20 + PM2 + Nginx |
| AWS RDS PostgreSQL | PostgreSQL 16 on the server |
| Wandbox / remote compilers | Piston (sandboxed runner in Docker) |
| AWS S3 (optional, currently off) | MinIO (optional) |

**Sized for:** 1 server, 64 CPU cores, ~198 GB RAM — 5,000 students at once (MCQ exams, coding exams, coding hackathons). Each exam slot capacity is set by the admin, from 1 to 1,500 students.
Also needed: NVMe/SSD storage, a **wired 1 Gbps (or faster) network link**, a static LAN IP and a **UPS** (battery backup).
No load balancer or second server is required; PM2 spreads students across CPU cores and Nginx is the single entry point.

Run every command as a user with `sudo`. Replace values in `CAPITALS`.

---

## Step 1 — Update the server and set basics

```bash
sudo apt update && sudo apt -y upgrade
sudo timedatectl set-timezone Asia/Kolkata
sudo apt -y install curl wget git unzip ca-certificates gnupg build-essential ufw
```

Give the server a static IP (ask your network admin, or edit `/etc/netplan/*.yaml`).

## Step 2 — Firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

PostgreSQL (5432), Piston (2000) and the app (3000) stay closed to the network — only Nginx is public.

## Step 3 — Install Node.js 20, pnpm and PM2

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt -y install nodejs
sudo corepack enable
sudo corepack prepare pnpm@9.15.9 --activate
sudo npm install -g pm2
node -v && pnpm -v && pm2 -v
```

## Step 4 — Install PostgreSQL

```bash
sudo apt -y install postgresql postgresql-contrib
sudo systemctl enable --now postgresql
psql --version
```

Ubuntu 24.04 ships PostgreSQL 16 — that is all we need. The database starts empty (nothing is copied from AWS).

Create the app database and user (pick a strong password, avoid `@ : / ? #` in it):

```bash
sudo -u postgres psql <<'SQL'
CREATE ROLE talenthub LOGIN PASSWORD 'CHANGE_DB_PASSWORD';
CREATE DATABASE talenthub OWNER talenthub;
SQL
```

## Step 5 — Install compilers + Piston (sandboxed code runner)

Without a sandbox, student code runs directly on the server and could read files like `.env`.
Piston runs each submission in an isolated container.

```bash
# Docker
sudo apt -y install docker.io docker-compose-v2
sudo systemctl enable --now docker

# Piston API, bound to localhost only.
# The app asks for 8 s run / 10 s compile limits — Piston's default run limit is 3 s and would reject every job.
# 48 parallel jobs leaves the other cores for the web app and PostgreSQL.
sudo docker run -d --name piston --restart unless-stopped --privileged \
  -p 127.0.0.1:2000:2000 -v piston_packages:/piston/packages \
  -e PISTON_RUN_TIMEOUT=8000 \
  -e PISTON_COMPILE_TIMEOUT=10000 \
  -e PISTON_MAX_CONCURRENT_JOBS=48 \
  -e PISTON_OUTPUT_MAX_SIZE=65536 \
  -e PISTON_MAX_PROCESS_COUNT=128 \
  ghcr.io/engineer-man/piston

# Install the exact language versions the app requests (lib/coding/languages.ts)
git clone https://github.com/engineer-man/piston.git ~/piston-cli
cd ~/piston-cli/cli && npm install && cd ~
node ~/piston-cli/cli/index.js -u http://127.0.0.1:2000 ppman install python=3.10.0
node ~/piston-cli/cli/index.js -u http://127.0.0.1:2000 ppman install java=15.0.2
node ~/piston-cli/cli/index.js -u http://127.0.0.1:2000 ppman install gcc=10.2.0
node ~/piston-cli/cli/index.js -u http://127.0.0.1:2000 ppman install node=18.15.0
# optional: go=1.16.2  mono=6.12.0

curl -s http://127.0.0.1:2000/api/v2/runtimes
```

Test that Python and Java actually run (you should see `hi` in both outputs):

```bash
curl -s -X POST http://127.0.0.1:2000/api/v2/execute -H 'Content-Type: application/json' \
  -d '{"language":"python","version":"3.10.0","files":[{"content":"print(\"hi\")"}],"run_timeout":8000}'
curl -s -X POST http://127.0.0.1:2000/api/v2/execute -H 'Content-Type: application/json' \
  -d '{"language":"java","version":"15.0.2","files":[{"name":"Main.java","content":"public class Main{public static void main(String[] a){System.out.println(\"hi\");}}"}],"run_timeout":8000}'
```

`.env` sets `CODING_SANDBOX_ONLY=1`, so student code **only** ever runs inside Piston — if Piston is down,
students see "try again" instead of their code running unprotected on the server.

## Step 6 — Get the code

```bash
sudo useradd --system --create-home --shell /bin/bash talenthub
sudo mkdir -p /opt/talenthub /var/log/talenthub
sudo chown talenthub:talenthub /opt/talenthub /var/log/talenthub
sudo -iu talenthub
git clone https://github.com/Ramachandra-Hub/Talenthub.git /opt/talenthub
cd /opt/talenthub
```

(Private repo: use a GitHub personal access token as the password.)

## Step 7 — Configure the environment

```bash
cp deploy/onprem/env.onprem.example .env
nano .env
chmod 600 .env
```

Set: database password, `AUTH_SECRET` (generate a fresh one — the new database is empty, there are no old logins to keep:
`openssl rand -base64 32`), `AUTH_URL` + `NEXT_PUBLIC_APP_URL` (your new address), and the admin email/password
(password minimum 8 characters — this becomes your first admin login in Step 8).

Keep `USE_AWS_STACK=true` — it selects the app's own login system, not AWS.
Keep `AUTO_RDS_SCHEMA=false` and `SKIP_DB_PUSH_AT_BUILD=true` so the database is never changed automatically.

## Step 8 — Install, create tables, create admin, build

```bash
pnpm install --frozen-lockfile
pnpm exec prisma db push --skip-generate
```

Our database is **empty**, so this creates all tables fresh — expect "Your database is now in sync with the Prisma schema".

Now create the first admin account (email/password come from your `.env`):

```bash
node scripts/bootstrap-admin-aws.mjs
```

(Despite the "aws" in the filename, it simply creates the admin in whatever database `.env` points to — our new local one.
You should see "Admin ready" with your email.)

```bash
pnpm build
```

## Step 9 — Run with PM2 (auto-start on boot)

```bash
WEB_INSTANCES=32 pm2 start deploy/onprem/ecosystem.config.cjs --env production
pm2 save
pm2 status
curl -I http://127.0.0.1:3000
exit   # back to your sudo user
sudo env PATH=$PATH pm2 startup systemd -u talenthub --hp /home/talenthub
```

`pm2 status` should list **32** `talenthub-web` workers, all `online`.
32 workers × 20 database connections (from `.env`) = 640 connections — Step 12 raises PostgreSQL's limit to 1000 to fit.

## Step 10 — Nginx

```bash
sudo apt -y install nginx
sudo cp /opt/talenthub/deploy/onprem/nginx-talenthub.conf /etc/nginx/sites-available/talenthub
sudo sed -i 's/SERVER_NAME/talenthub.your-college.ac.in/g' /etc/nginx/sites-available/talenthub
sudo ln -s /etc/nginx/sites-available/talenthub /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

## Step 11 — HTTPS (required: browsers block camera/proctoring on plain HTTP)

**A. Public domain** (DNS points to the server, ports 80/443 open from internet):

```bash
sudo apt -y install certbot python3-certbot-nginx
sudo certbot --nginx -d talenthub.your-college.ac.in
```

**B. LAN only** — use your college's internal certificate, or self-signed:

```bash
sudo mkdir -p /etc/ssl/talenthub
sudo openssl req -x509 -nodes -days 825 -newkey rsa:2048 \
  -keyout /etc/ssl/talenthub/talenthub.key -out /etc/ssl/talenthub/talenthub.crt \
  -subj "/CN=SERVER_IP" -addext "subjectAltName=IP:SERVER_IP"
```

Then uncomment the `443` block in `/etc/nginx/sites-available/talenthub` and `sudo systemctl reload nginx`.
(Self-signed shows a browser warning until the certificate is installed on lab PCs.)

## Step 12 — Tune the server for 5,000 students at once

Default Ubuntu, PostgreSQL and Nginx settings break at a few hundred users. Run all four parts once.

**A. PostgreSQL** (default allows only 100 connections):

```bash
sudo -u postgres psql <<'SQL'
ALTER SYSTEM SET max_connections = 1000;
ALTER SYSTEM SET shared_buffers = '32GB';
ALTER SYSTEM SET effective_cache_size = '128GB';
ALTER SYSTEM SET work_mem = '16MB';
ALTER SYSTEM SET maintenance_work_mem = '2GB';
ALTER SYSTEM SET wal_buffers = '64MB';
ALTER SYSTEM SET random_page_cost = 1.1;
ALTER SYSTEM SET max_worker_processes = 16;
ALTER SYSTEM SET max_parallel_workers = 16;
SQL
sudo systemctl restart postgresql
sudo -u postgres psql -c 'SHOW max_connections;'
```

**B. Linux network + open-file limits:**

```bash
sudo tee /etc/sysctl.d/99-talenthub.conf >/dev/null <<'EOF'
net.core.somaxconn = 65535
net.ipv4.tcp_max_syn_backlog = 65535
net.ipv4.ip_local_port_range = 1024 65000
net.ipv4.tcp_tw_reuse = 1
fs.file-max = 2097152
EOF
sudo sysctl --system

sudo mkdir -p /etc/systemd/system/pm2-talenthub.service.d
printf '[Service]\nLimitNOFILE=1048576\n' | sudo tee /etc/systemd/system/pm2-talenthub.service.d/limits.conf
sudo systemctl daemon-reload && sudo systemctl restart pm2-talenthub
```

**C. Nginx** (default allows only 768 connections per worker):

```bash
sudo sed -i 's/worker_connections [0-9]*;/worker_connections 16384;/' /etc/nginx/nginx.conf
grep -q worker_rlimit_nofile /etc/nginx/nginx.conf || sudo sed -i '/^worker_processes/a worker_rlimit_nofile 65535;' /etc/nginx/nginx.conf
sudo nginx -t && sudo systemctl reload nginx
```

**D. Check everything after a reboot:**

```bash
sudo reboot
# reconnect with ssh, then:
sudo -iu talenthub pm2 status
sudo docker ps
curl -s http://127.0.0.1:3000/api/health
```

**Exam-day tips for 5,000 students:**

- Ask students to log in **10 minutes early** so 5,000 logins don't all happen in the same second.
- One slot holds up to 1,500 students. For 5,000 at once, open four slots together (for example 1,500 + 1,500 + 1,000 + 1,000).
- Plan hackathon problems with **≤ 10 test cases**: every test case is a separate compile + run in Piston.
- Watch the server live during the exam with `htop` (`sudo apt -y install htop`) and `sudo -iu talenthub pm2 monit`.

## Step 13 — (Optional) MinIO for resume / proctoring file uploads

```bash
sudo useradd --system --no-create-home minio-user
sudo mkdir -p /srv/minio && sudo chown minio-user:minio-user /srv/minio
wget https://dl.min.io/server/minio/release/linux-amd64/minio
wget https://dl.min.io/client/mc/release/linux-amd64/mc
sudo install minio mc /usr/local/bin/

sudo tee /etc/default/minio >/dev/null <<'EOF'
MINIO_ROOT_USER=minioadmin
MINIO_ROOT_PASSWORD=CHANGE_MINIO_ROOT_PASSWORD
MINIO_VOLUMES=/srv/minio
MINIO_OPTS="--address :9000 --console-address 127.0.0.1:9001"
EOF

sudo tee /etc/systemd/system/minio.service >/dev/null <<'EOF'
[Unit]
Description=MinIO
After=network-online.target
[Service]
User=minio-user
Group=minio-user
EnvironmentFile=/etc/default/minio
ExecStart=/usr/local/bin/minio server $MINIO_OPTS $MINIO_VOLUMES
Restart=always
[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload && sudo systemctl enable --now minio
sudo ufw allow 9000/tcp

mc alias set local http://127.0.0.1:9000 minioadmin CHANGE_MINIO_ROOT_PASSWORD
mc mb local/talenthub
mc admin user add local talenthub-app CHANGE_APP_SECRET
mc admin policy attach local readwrite --user talenthub-app
```

Uncomment the `AWS_S3_*` lines in `/opt/talenthub/.env` (`AWS_S3_ENDPOINT=http://SERVER_IP:9000`), then
`sudo -iu talenthub bash -c 'cd /opt/talenthub && pm2 reload talenthub-web'`.

## Step 14 — Nightly backups

```bash
sudo chmod +x /opt/talenthub/deploy/onprem/backup-postgres.sh
sudo /opt/talenthub/deploy/onprem/backup-postgres.sh
echo '30 2 * * * root /opt/talenthub/deploy/onprem/backup-postgres.sh >> /var/log/talenthub/backup.log 2>&1' | sudo tee /etc/cron.d/talenthub-backup
```

Copy `/var/backups/talenthub` to another machine or USB drive regularly.

Restore a backup:
`sudo -u postgres pg_restore --clean --no-owner -d talenthub /var/backups/talenthub/FILE.dump`

## Step 15 — Test, then switch off AWS

1. Open `https://YOUR_ADDRESS/api/health` → database should be `ok`.
2. Log in as admin at `/auth/login/admin` with the email/password from Step 7.
3. Create your student accounts and test data from the admin dashboard (everything starts empty).
4. Try the dashboard, run a coding problem, take a test exam.
5. Point students to the new address (DNS / announcement).
6. Since no AWS data is being moved, you can delete the RDS instance and the Vercel project as soon as the above works.

## Updating the app later

```bash
sudo -iu talenthub
cd /opt/talenthub
git pull
pnpm install --frozen-lockfile
pnpm build
pm2 reload talenthub-web
```

## Troubleshooting

| Symptom | Check |
|---|---|
| Site not loading | `pm2 logs talenthub-web`, `sudo nginx -t`, `sudo systemctl status nginx` |
| "Can't reach database" | `sudo systemctl status postgresql`, password in `.env`, `DATABASE_SSL=disable` |
| Login redirects to wrong URL | `AUTH_URL` / `NEXT_PUBLIC_APP_URL` must match the browser address; rebuild |
| Code doesn't run | `curl http://127.0.0.1:2000/api/v2/runtimes`, `sudo docker logs piston` |
| "Remote compiler timed out" during a contest | Piston queue is full: check `htop`; raise `PISTON_MAX_CONCURRENT_JOBS` (re-create the container) or `PISTON_TIMEOUT_MS` |
| "Too many connections" / database errors under load | `SHOW max_connections;` must exceed `WEB_INSTANCES × connection_limit` |
| Camera blocked | Site must be HTTPS (Step 11) |
