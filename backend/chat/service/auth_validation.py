from django import forms


class RegistrationForm(forms.Form):
    username = forms.RegexField(r'^[a-zA-Z0-9_-]{3,40}$', max_length=40,
                               error_messages={'invalid': 'Tên đăng nhập phải từ 3–40 ký tự (chữ không dấu, số, _, -).'})
    email = forms.EmailField(max_length=254)
    password = forms.CharField(min_length=8, max_length=1024, strip=False)
    confirmPassword = forms.CharField(max_length=1024, strip=False)

    def clean(self):
        data = super().clean()
        if data.get('password') and not data['password'].strip():
            self.add_error('password', 'Không được để trống mật khẩu.')
        if data.get('password') != data.get('confirmPassword'):
            self.add_error('confirmPassword', 'Mật khẩu xác nhận không khớp.')
        if data.get('email'):
            data['email'] = data['email'].lower()
        return data


class LoginForm(forms.Form):
    username = forms.CharField(max_length=150)
    password = forms.CharField(max_length=1024, strip=False)

    def clean_password(self):
        password = self.cleaned_data['password']
        if not password.strip():
            raise forms.ValidationError('Không được để trống mật khẩu.')
        return password
