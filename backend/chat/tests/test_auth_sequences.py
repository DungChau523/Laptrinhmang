from datetime import timedelta
from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.db import IntegrityError
from django.test import Client, TestCase, override_settings
from django.utils import timezone
from chat.database.models import LoginThrottle, RegistrationEmail


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class AuthSequenceTests(TestCase):
    def setUp(self):
        self.data = {'username': 'alice', 'email': 'alice@example.com',
                     'password': 'Green-Forest-794!', 'confirmPassword': 'Green-Forest-794!'}

    def post(self, path, data):
        return self.client.post('/api/auth/' + path + '/', data, content_type='application/json')

    def test_registration_rejects_missing_malformed_and_weak_inputs(self):
        cases = [
            {}, {'username': ' '}, {'username': 'ab'}, {'username': 'x' * 41},
            {'username': 'bad name'}, {'username': 'có_dấu'}, {'username': 'bad@name'},
            {'email': ''}, {'email': 'not-email'}, {'password': 'short', 'confirmPassword': 'short'},
            {'confirmPassword': 'different'}, {'password': '        ', 'confirmPassword': '        '},
            {'password': '123456789', 'confirmPassword': '123456789'},
            {'password': 'password', 'confirmPassword': 'password'},
            {'password': 'alice@example.com', 'confirmPassword': 'alice@example.com'},
        ]
        for changes in cases:
            with self.subTest(changes=changes):
                data = {} if changes == {} else {**self.data, **changes}
                response = self.post('register', data)
                self.assertEqual(response.status_code, 400)
                self.assertIn('error', response.json())
        for invalid in [[], None, 42, {'username': False}]:
            self.assertEqual(self.post('register', invalid).status_code, 400)
        self.assertEqual(self.client.post('/api/auth/register/', '{', content_type='application/json').status_code, 400)
        self.assertEqual(get_user_model().objects.count(), 0)

    def test_registration_success_unique_identity_and_hash(self):
        with override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.PBKDF2PasswordHasher']):
            result = self.post('register', {**self.data, 'email': 'Alice@EXAMPLE.com'})
            self.assertEqual(result.status_code, 201)
            self.assertEqual(result.json()['username'], 'alice')
            user = get_user_model().objects.get(username='alice')
            self.assertEqual(user.email, 'alice@example.com')
            self.assertTrue(user.password.startswith('pbkdf2_sha256$'))
            self.assertTrue(user.check_password(self.data['password']))
        self.assertEqual(RegistrationEmail.objects.get().user, user)
        self.assertEqual(self.post('register', {**self.data, 'email': 'other@example.com'}).status_code, 409)
        self.assertEqual(self.post('register', {**self.data, 'username': 'other', 'email': 'ALICE@EXAMPLE.COM'}).status_code, 409)
        self.assertEqual(get_user_model().objects.count(), 1)

    def test_legacy_email_and_database_conflict(self):
        get_user_model().objects.create_user('legacy', email='Existing@Example.com')
        self.assertEqual(self.post('register', {**self.data, 'email': 'existing@example.com'}).status_code, 409)
        with patch('chat.service.auth.users.register', side_effect=IntegrityError('unique conflict')):
            self.assertEqual(self.post('register', self.data).status_code, 409)
        self.assertFalse(get_user_model().objects.filter(username='alice').exists())

    def test_login_wrong_missing_disabled_and_legacy_account(self):
        user = get_user_model().objects.create_user('alice', password=self.data['password'])
        for data in [{}, {'username': ' '}, {'username': 'alice', 'password': '   '}]:
            self.assertEqual(self.post('login', data).status_code, 400)
        wrong = self.post('login', {'username': 'alice', 'password': 'wrong-password'})
        missing = self.post('login', {'username': 'nobody', 'password': 'wrong-password'})
        self.assertEqual(wrong.status_code, 401)
        self.assertEqual(missing.status_code, 401)
        self.assertEqual(wrong.json(), missing.json())
        user.is_active = False
        user.save()
        result = self.post('login', {'username': 'alice', 'password': self.data['password']})
        self.assertEqual(result.status_code, 403)
        self.assertNotIn('sessionid', self.client.cookies)
        # Do not lock existing users out solely because registration limits changed.
        get_user_model().objects.create_user('an', password='oldpwd')
        self.assertEqual(self.post('login', {'username': 'an', 'password': 'oldpwd'}).status_code, 200)

    @override_settings(LOGIN_FAILURE_LIMIT=2)
    def test_login_rate_limit_expiry_and_success_reset(self):
        get_user_model().objects.create_user('alice', password=self.data['password'])
        payload = {'username': 'alice', 'password': 'wrong-password'}
        self.assertEqual(self.post('login', payload).status_code, 401)
        blocked = self.post('login', payload)
        self.assertEqual(blocked.status_code, 429)
        self.assertGreater(int(blocked['Retry-After']), 0)
        self.assertLessEqual(int(blocked['Retry-After']), 300)
        good = {**payload, 'password': self.data['password']}
        self.assertEqual(self.post('login', good).status_code, 429)
        LoginThrottle.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.post('login', good).status_code, 200)
        self.assertEqual(LoginThrottle.objects.count(), 0)
        self.post('logout', {})
        self.assertEqual(self.post('login', payload).status_code, 401)
        self.assertEqual(self.post('login', good).status_code, 200)
        self.assertEqual(LoginThrottle.objects.count(), 0)

    def test_csrf_is_json_for_every_auth_post(self):
        client = Client(enforce_csrf_checks=True)
        for endpoint in ['register', 'login', 'logout']:
            result = client.post('/api/auth/' + endpoint + '/', self.data, content_type='application/json')
            self.assertEqual(result.status_code, 403)
            self.assertEqual(result.json()['code'], 'csrf_failed')
        client.get('/api/auth/session/')
        result = client.post('/api/auth/login/', self.data, content_type='application/json',
                             HTTP_X_CSRFTOKEN='invalid')
        self.assertEqual(result.status_code, 403)
        self.assertEqual(result.json()['code'], 'csrf_failed')

