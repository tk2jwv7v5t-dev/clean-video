import pytest

from app.fetch import FetchError, check_url


@pytest.mark.parametrize("url", [
    "http://127.0.0.1/x.mkv",
    "http://localhost/x.mkv",
    "http://10.0.0.5/x.mkv",
    "http://169.254.169.254/latest/meta-data",
    "http://[::1]/x.mkv",
    "ftp://example.com/x.mkv",
    "file:///etc/passwd",
    "not a url",
])
def test_rejects_unsafe_urls(url):
    with pytest.raises(FetchError):
        check_url(url, allow_private=False)


def test_private_allowed_when_enabled():
    check_url("http://127.0.0.1/x.mkv", allow_private=True)
