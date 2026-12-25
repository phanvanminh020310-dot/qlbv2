// Chạy trước khi vẽ trang để không nháy nền trắng khi đang dùng nền tối.
(function () {
  var t = null;
  try { t = localStorage.getItem('qlbs-nen'); } catch (e) {}
  var dark = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
})();
