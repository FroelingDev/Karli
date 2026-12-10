FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
ENV DISPLAY=:99
ENV GTK_MODULES=gail:atk-bridge
ENV QT_ACCESSIBILITY=1
ENV ACCESSIBILITY_ENABLED=1
ENV NO_AT_BRIDGE=0

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    gnupg \
    git \
    jq \
    ripgrep \
    python3 \
    python3-pip \
    python3-venv \
    xvfb \
    openbox \
    x11vnc \
    novnc \
    websockify \
    dbus-x11 \
    at-spi2-core \
    libatk-adaptor \
    xfce4-terminal \
    xdotool \
    x11-utils \
    wmctrl \
    scrot \
    fonts-liberation \
    fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/*

# Install Node.js 22 LTS
RUN curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

# Install Vercel Labs computer-use & browser-use CLIs (fail build if missing)
RUN npm install -g agent-desktop agent-browser
RUN agent-browser install --with-deps

WORKDIR /workspace
RUN mkdir -p /karli-browser-profiles
COPY entrypoint.sh /usr/local/bin/karli-vm-entrypoint.sh
RUN chmod +x /usr/local/bin/karli-vm-entrypoint.sh

EXPOSE 6080

ENTRYPOINT ["/usr/local/bin/karli-vm-entrypoint.sh"]
