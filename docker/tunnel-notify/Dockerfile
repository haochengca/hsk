FROM alpine:3.20

# curl 发通知；docker-cli 读 cloudflared 容器日志；grep 需 GNU 版支持 --line-buffered
RUN apk add --no-cache curl docker-cli grep

COPY docker/tunnel-notify/notify.sh /usr/local/bin/notify.sh
RUN chmod +x /usr/local/bin/notify.sh

ENTRYPOINT ["/bin/sh", "/usr/local/bin/notify.sh"]
