// Chạy trước khi vẽ trang để không nháy nền trắng khi đang dùng nền tối.
// Mặc định nền sáng, kể cả khi máy đặt nền tối. Chỉ tối khi người dùng tự bấm chọn trong phần mềm.
(function () {
  var t = null;
  try { t = localStorage.getItem('qlbs-nen'); } catch (e) {}
  document.documentElement.classList.toggle('dark', t === 'dark');
})();
