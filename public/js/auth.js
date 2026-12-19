document.addEventListener('DOMContentLoaded', () => {
  // Password visibility toggles
  document.querySelectorAll('.toggle-password').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.target;
      const input = document.getElementById(targetId);
      if (!input) return;
      const isHidden = input.type === 'password';
      input.type = isHidden ? 'text' : 'password';
      btn.textContent = isHidden ? 'Ẩn' : 'Hiện';
    });
  });

  // LOGIN FORM
  const loginForm = document.getElementById('loginForm');
  if (loginForm) {
    if (getToken()) {
      window.location.href = '/dashboard.html';
      return;
    }

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const identifier = document.getElementById('identifier').value.trim();
      const password = document.getElementById('password').value;
      const remember = document.getElementById('remember').checked;
      const submitBtn = loginForm.querySelector('button[type="submit"]');

      if (!identifier || !password) {
        showToast('Vui lòng nhập tài khoản và mật khẩu.', 'error');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Đang đăng nhập...';
      try {
        const res = await apiRequest('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ identifier, password }),
        });
        saveSession(res.token, res.user, remember);
        showToast(`Xin chào ${res.user.username}!`, 'success');
        setTimeout(() => {
          window.location.href = '/dashboard.html';
        }, 400);
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Đăng nhập';
      }
    });
  }

  // REGISTER FORM
  const registerForm = document.getElementById('registerForm');
  if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('username').value.trim();
      const full_name = document.getElementById('fullName').value.trim();
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;
      const confirmPassword = document.getElementById('confirmPassword').value;
      const submitBtn = registerForm.querySelector('button[type="submit"]');

      if (password !== confirmPassword) {
        showToast('Mật khẩu xác nhận không khớp.', 'error');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Đang tạo tài khoản...';
      try {
        await apiRequest('/auth/register', {
          method: 'POST',
          body: JSON.stringify({ username, full_name, email, password }),
        });
        showToast('Đăng ký thành công! Đang chuyển về trang đăng nhập...', 'success');
        setTimeout(() => {
          window.location.href = '/login.html';
        }, 900);
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Đăng ký';
      }
    });
  }

  // FORGOT PASSWORD (2 steps)
  const requestResetForm = document.getElementById('requestResetForm');
  const confirmResetForm = document.getElementById('confirmResetForm');
  if (requestResetForm && confirmResetForm) {
    let currentEmail = '';

    requestResetForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('resetEmail').value.trim();
      const submitBtn = requestResetForm.querySelector('button[type="submit"]');
      const banner = document.getElementById('resetCodeBanner');

      submitBtn.disabled = true;
      submitBtn.textContent = 'Đang tạo mã...';
      try {
        const res = await apiRequest('/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        currentEmail = email;
        requestResetForm.style.display = 'none';
        confirmResetForm.style.display = 'block';
        if (banner) {
          banner.classList.add('show');
          banner.innerHTML = `Mã xác nhận demo (local): <strong>${res.demo_reset_code}</strong> (hiệu lực ${res.expires_in_minutes} phút)`;
        }
        document.getElementById('resetCode').value = res.demo_reset_code || '';
        showToast('Đã tạo mã xác nhận thành công.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Gửi mã xác nhận';
      }
    });

    confirmResetForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const reset_code = document.getElementById('resetCode').value.trim();
      const new_password = document.getElementById('newPassword').value;
      const confirmNewPassword = document.getElementById('confirmNewPassword').value;
      const submitBtn = confirmResetForm.querySelector('button[type="submit"]');

      if (new_password !== confirmNewPassword) {
        showToast('Mật khẩu mới xác nhận không khớp.', 'error');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Đang cập nhật...';
      try {
        await apiRequest('/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ email: currentEmail, reset_code, new_password }),
        });
        showToast('Đổi mật khẩu thành công! Đang chuyển về đăng nhập...', 'success');
        setTimeout(() => {
          window.location.href = '/login.html';
        }, 900);
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Đặt lại mật khẩu';
      }
    });
  }
});
