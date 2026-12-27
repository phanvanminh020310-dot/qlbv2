// Phần mềm cũ cùng tên miền từng cài tệp này vào trình duyệt. Bản này chỉ để trình duyệt tự gỡ nó đi.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.registration.unregister()));
