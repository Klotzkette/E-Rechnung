# SPDX-License-Identifier: MIT OR Apache-2.0
"""Web-Run-Protokoll und Dateizuordnung ohne Karte, Desktop oder Fremdsoftware."""
from base64 import b64encode
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from urllib.parse import urlencode

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "Signatur"))
import desktop
import webjob


class SecSigner(unittest.TestCase):
    def test_finish_is_not_a_signing_or_download_endpoint(self):
        origin = "http://127.0.0.1:4567/"
        url = origin + "a" * 43 + "/"
        for detached in (False, True):
            payload = webjob.request_bytes(b"%PDF-1.7", "name", url, detached=detached)
            params = dict(line.split(" ", 1) for line in payload.decode("ascii").splitlines())
            self.assertEqual(params["-SignatureFormatType"], "0" if detached else "3")
            self.assertEqual(params["-PostURL"], url + "result")
            self.assertEqual(params["-FinishURL"], origin + "secsigner-fertig")
            self.assertEqual(params["-CancelURL"], url + "cancel")
            self.assertEqual(params["-ErrorURL"], url + "error")

    def test_verified_web_run_pdf_responses(self):
        original = b"%PDF-1.7 original"
        signed = original + b"\xfb\xff"
        verify = Mock()
        with patch.dict(sys.modules, {"webauth": SimpleNamespace(verify_pdf=verify)}):
            for form in ({"Signature": signed}, {"SignedData.0": signed, "Signature.0": b"cms"},
                         {"SignedData.1": original, "Signature.1": signed}):
                verify.reset_mock()
                raw = urlencode({name: b64encode(value) for name, value in form.items()}).encode()
                self.assertEqual(webjob.result_bytes(original, raw + b"&\r\n"), signed)
                verify.assert_called_once_with(original, signed)
            verify.reset_mock()
            part = b"Signature=" + b64encode(signed)
            for raw in (part + b"&Signature.1=YQ==", part + b"&Signature.2=YQ==",
                        b"Signature=" + b64encode(original), b"Signature=!", b"Signature=YQ=="):
                with self.assertRaises(ValueError):
                    webjob.result_bytes(original, raw)
            verify.assert_not_called()
            verify.side_effect = ValueError("Keine gültige Signatur")
            with self.assertRaisesRegex(ValueError, "Keine gültige Signatur"):
                webjob.result_bytes(original, part)

    def test_association_only_reports_status_and_never_opens_on_probe(self):
        with patch.object(desktop.sys, "platform", "win32"), \
                patch.object(desktop.os, "startfile", create=True) as launch, \
                patch.object(desktop.os.path, "isfile", return_value=True), \
                patch.object(desktop, "_association") as assoc:
            for handler, status in (
                (r"C:\Program Files\SecSigner\SecSigner.exe", "ready"),
                (r"C:\Program Files\SecSigner\SecSigner Web-Run.exe", "ready"),
                (r"C:\Program Files\SecSigner\editor.exe", "other"),
                (r"\\server\app\SecSigner.exe", "other"),
                ("SecSigner.exe", "other"), ("", "missing"),
            ):
                assoc.return_value = handler
                self.assertEqual(desktop.secsigner_status(), status)
            assoc.side_effect = [r"C:\Java\javaw.exe", r'javaw -jar "C:\SecSigner\SecSigner.jar"']
            self.assertEqual(desktop.secsigner_status(), "ready")
            assoc.side_effect = OSError()
            self.assertEqual(desktop.secsigner_status(), "unknown")
            launch.assert_not_called()

    def test_no_automatic_handoff_to_unrelated_app(self):
        file = "Rechnung.secsignerwr"
        with patch.object(desktop.sys, "platform", "win32"), \
                patch.object(desktop.os, "startfile", create=True) as launch, \
                patch.object(desktop, "secsigner_status") as status:
            for status.return_value in ("missing", "unknown", "other"):
                with self.assertRaises(OSError):
                    desktop._launch(file)
            launch.assert_not_called()
            status.return_value = "ready"
            desktop._launch(file)
            launch.assert_called_once_with(file, "open")
