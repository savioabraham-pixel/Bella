"""The check that stands between a Google token and somebody's conversations.

Signed here with a throwaway key, whose certificate takes the place of Google's.
"""

from __future__ import annotations

import datetime as dt
from typing import Any

import jwt
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

from app.core.config import Settings
from app.core.errors import AppError
from app.modules.auth.firebase import FirebaseVerifier

pytestmark = pytest.mark.security

PROJECT = "bella-test-project"
GOOGLE = rsa.generate_private_key(public_exponent=65537, key_size=2048)
STRANGER = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def certificate(key: rsa.RSAPrivateKey) -> str:
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "test")])
    now = dt.datetime.now(tz=dt.UTC)
    signed = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(1)
        .not_valid_before(now)
        .not_valid_after(now + dt.timedelta(days=1))
        .sign(key, hashes.SHA256())
    )
    return signed.public_bytes(serialization.Encoding.PEM).decode()


@pytest.fixture
def verifier(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> FirebaseVerifier:
    async def certificates(_self: FirebaseVerifier) -> tuple[dict[str, str], int]:
        return {"key-1": certificate(GOOGLE)}, 3600

    monkeypatch.setattr(FirebaseVerifier, "_fetch_certificates", certificates)
    return FirebaseVerifier(settings.model_copy(update={"firebase_project_id": PROJECT}))


def token(
    *, key: Any = GOOGLE, algorithm: str = "RS256", kid: str = "key-1", age: int = 0, **claims: Any
) -> str:
    issued = dt.datetime.now(tz=dt.UTC) - dt.timedelta(seconds=age)
    payload = {
        "iss": f"https://securetoken.google.com/{PROJECT}",
        "aud": PROJECT,
        "sub": "google-uid",
        "iat": issued,
        "exp": issued + dt.timedelta(hours=1),
        "email": "Asha.Verma@gmail.com",
        "email_verified": True,
        "name": "Asha Verma",
        "firebase": {"sign_in_provider": "google.com"},
    }
    return jwt.encode(payload | claims, key, algorithm=algorithm, headers={"kid": kid})


async def test_a_token_from_google_is_accepted(verifier: FirebaseVerifier) -> None:
    claims = await verifier.verify(token())

    assert claims.uid == "google-uid"
    assert claims.email == "Asha.Verma@gmail.com"
    assert claims.display_name == "Asha Verma"


async def test_only_the_provider_says_which_number_is_confirmed(
    verifier: FirebaseVerifier,
) -> None:
    assert (await verifier.verify(token())).phone_number is None
    assert (await verifier.verify(token(phone_number="+15550100"))).phone_number == "+15550100"


async def test_a_clock_slightly_behind_googles_does_not_matter(verifier: FirebaseVerifier) -> None:
    assert (await verifier.verify(token(age=-5))).uid == "google-uid"


@pytest.mark.parametrize(
    ("forged", "code"),
    [
        pytest.param({"key": STRANGER}, "id_token_invalid", id="signed by somebody else"),
        pytest.param({"kid": "key-2"}, "id_token_invalid", id="signed with an unknown key"),
        pytest.param({"key": None, "algorithm": "none"}, "id_token_invalid", id="not signed"),
        pytest.param(
            {"key": "a-shared-secret-of-32-characters", "algorithm": "HS256"},
            "id_token_invalid",
            id="the mock's signature",
        ),
        pytest.param({"aud": "another-project"}, "id_token_invalid", id="for another project"),
        pytest.param(
            {"iss": "https://accounts.google.com"}, "id_token_invalid", id="from another issuer"
        ),
        pytest.param({"age": 3700}, "id_token_expired", id="expired"),
        pytest.param({"age": -300}, "id_token_invalid", id="from the future"),
        pytest.param({"sub": ""}, "id_token_invalid", id="about nobody"),
        pytest.param({"email": "asha@example.test"}, "gmail_only", id="not a Gmail address"),
        pytest.param({"email": "asha@notgmail.com"}, "gmail_only", id="looks like Gmail"),
        pytest.param({"email": None}, "gmail_only", id="no address"),
        pytest.param({"email_verified": False}, "gmail_only", id="an unproven Gmail address"),
    ],
)
async def test_anything_else_is_refused(
    verifier: FirebaseVerifier, forged: dict[str, Any], code: str
) -> None:
    with pytest.raises(AppError) as refused:
        await verifier.verify(token(**forged))
    assert refused.value.code == code
