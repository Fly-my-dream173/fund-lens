// 只在正式站点开启课堂问答。本地文件及其他站点保留离线计算功能。
window.FUND_WORKER_URL = window.location.origin === "https://fly-my-dream173.github.io"
  ? "https://fund-lens-api.pages.dev"
  : "";
