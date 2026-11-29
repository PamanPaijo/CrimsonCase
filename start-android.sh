#!/data/data/com.termux/files/usr/bin/bash
# Menjalankan server Crimson Case di Android (Termux)
# Pemakaian:  bash start-android.sh

cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js belum terpasang. Memasang sekarang (butuh internet)..."
  pkg install -y nodejs-lts || pkg install -y nodejs
fi

if [ ! -d node_modules/express ] || [ ! -d node_modules/ws ]; then
  echo "Memasang modul game (butuh internet)..."
  npm install --omit=dev
fi

# Cegah Android mematikan server saat layar mati
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock

node src/server/index.js
