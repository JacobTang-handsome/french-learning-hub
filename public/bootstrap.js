// A classic script also works when index.html is opened directly from Finder.
// The actual PWA module and service worker are only loaded over HTTP(S).
if (location.protocol === 'file:') {
  document.body.innerHTML = `<main class="file-help">
    <p class="eyebrow">FRENCH LEARNING HUB</p>
    <h1>还差一步，就能开始学习。</h1>
    <p class="intro">你打开的是应用的页面文件。请先启动本地应用，再进入学习册。</p>
    <section class="panel">
      <h2>在 Mac 上打开</h2>
      <ol class="install-steps">
        <li>在 Finder 打开 <strong>french-learning-hub</strong> 项目文件夹。</li>
        <li>双击 <strong>启动法语学习.command</strong>，浏览器会自动打开应用。</li>
        <li>保留启动窗口；关闭窗口会停止本地服务。</li>
      </ol>
      <p>如果已经启动，直接点击下面的按钮：</p>
      <a class="button primary" href="http://localhost:4173">打开学习册 →</a>
      <p class="note">收藏和学习进度保存在浏览器中。正常入口是 localhost 地址；无需反复打开这个 HTML 文件。</p>
    </section>
  </main>`;
} else {
  import('./app.js').catch(() => {
    const main = document.getElementById('main');
    if (main) main.innerHTML = '<section class="empty"><strong>应用脚本暂时未能加载</strong><p>请确认本地服务仍在运行，然后刷新页面。</p><a class="button" href="/">重新打开</a></section>';
  });
}
