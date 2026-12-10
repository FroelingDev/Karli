#!/usr/bin/env bash
set -euo pipefail

export DISPLAY=:99
export GTK_MODULES=gail:atk-bridge
export QT_ACCESSIBILITY=1
export ACCESSIBILITY_ENABLED=1
# Chromium runs inside an unprivileged container namespace in this image.
export AGENT_BROWSER_ARGS="--no-sandbox,--disable-dev-shm-usage"

# Start session D-Bus & AT-SPI accessibility daemon so agent-desktop sees Linux apps
eval "$(dbus-launch --sh-syntax)"
export DBUS_SESSION_BUS_ADDRESS
echo "export DBUS_SESSION_BUS_ADDRESS=${DBUS_SESSION_BUS_ADDRESS}" > /tmp/karli-dbus-env.sh
/usr/libexec/at-spi-bus-launcher --launch-immediately >/tmp/atspi.log 2>&1 &

# Virtual X11 framebuffer (1280x800, 24-bit color)
Xvfb :99 -screen 0 1280x800x24 -ac +extension GLX +render -noreset >/tmp/xvfb.log 2>&1 &
sleep 1

# Lightweight desktop window manager
openbox >/tmp/openbox.log 2>&1 &

# VNC server + noVNC WebSocket bridge on port 6080 for live viewing inside Karli
x11vnc -display :99 -nopw -forever -shared -rfbport 5900 -bg -o /tmp/x11vnc.log
websockify --web=/usr/share/novnc 6080 localhost:5900 >/tmp/novnc.log 2>&1 &

# Keep container alive
exec tail -f /dev/null
