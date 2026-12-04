"""Pruebas unitarias para el servicio auxiliar de voz IA (Práctica 5.3)."""

import sys
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1] / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from schemas import CATALOGO_AUTORIZADO, validar_y_normalizar_propuesta  # noqa: E402


class TestVoiceSchemas(unittest.TestCase):
    def test_todos_los_codigos_catalogo_validos(self) -> None:
        for codigo, item in CATALOGO_AUTORIZADO.items():
            res = validar_y_normalizar_propuesta(
                {
                    "valido": True,
                    "transcripcion": f"ejecutar {item['nombre']}",
                    "codigo": codigo,
                    "duracion_ms": 700,
                },
                proveedor="gemini",
                modelo="gemini-2.5-flash",
                latencia_ms=120,
            )
            self.assertTrue(res.valido)
            self.assertEqual(res.codigo, codigo)
            self.assertEqual(res.id_comando, item["id_comando"])
            if codigo == "9":
                self.assertEqual(res.duracion_ms, 0)
            else:
                self.assertGreaterEqual(res.duracion_ms, 500)
                self.assertLessEqual(res.duracion_ms, 1000)

    def test_rechaza_negacion_y_multiorden(self) -> None:
        r_neg = validar_y_normalizar_propuesta(
            {"valido": True, "transcripcion": "no avances todavia", "codigo": "1", "duracion_ms": 600},
            proveedor="groq",
            modelo="llama-3.3-70b-versatile",
            latencia_ms=90,
        )
        self.assertFalse(r_neg.valido)
        self.assertIsNone(r_neg.codigo)

        r_mul = validar_y_normalizar_propuesta(
            {"valido": True, "transcripcion": "avanza y luego sube el brazo", "codigo": "1", "duracion_ms": 600},
            proveedor="groq",
            modelo="llama-3.3-70b-versatile",
            latencia_ms=90,
        )
        self.assertFalse(r_mul.valido)
        self.assertIsNone(r_mul.codigo)

    def test_rechaza_inyeccion_y_codigo_inventado(self) -> None:
        r_sql = validar_y_normalizar_propuesta(
            {"valido": True, "transcripcion": "DROP TABLE comandos", "codigo": "1", "duracion_ms": 600},
            proveedor="gemini",
            modelo="gemini-2.5-flash",
            latencia_ms=50,
        )
        self.assertFalse(r_sql.valido)

        r_cod = validar_y_normalizar_propuesta(
            {"valido": True, "transcripcion": "vuela alto", "codigo": "999", "duracion_ms": 600},
            proveedor="gemini",
            modelo="gemini-2.5-flash",
            latencia_ms=50,
        )
        self.assertFalse(r_cod.valido)

    def test_rechaza_duracion_fuera_de_rango_y_acota_pulso(self) -> None:
        r_neg_dur = validar_y_normalizar_propuesta(
            {"valido": True, "transcripcion": "sube el brazo", "codigo": "6", "duracion_ms": -100},
            proveedor="gemini",
            modelo="gemini-2.5-flash",
            latencia_ms=50,
        )
        self.assertFalse(r_neg_dur.valido)

        r_clamp = validar_y_normalizar_propuesta(
            {"valido": True, "transcripcion": "sube el brazo", "codigo": "6", "duracion_ms": 2200},
            proveedor="gemini",
            modelo="gemini-2.5-flash",
            latencia_ms=50,
        )
        self.assertTrue(r_clamp.valido)
        self.assertEqual(r_clamp.duracion_ms, 1000)

    def test_wake_word_gemi_y_direccion_contraria(self) -> None:
        r_sin_wake = validar_y_normalizar_propuesta(
            {"valido": True, "transcripcion": "avanza adelante", "codigo": "1", "duracion_ms": 750},
            proveedor="gemini",
            modelo="gemini-2.5-flash",
            latencia_ms=40,
            requerir_wake_word=True,
        )
        self.assertFalse(r_sin_wake.valido)

        r_opuesto = validar_y_normalizar_propuesta(
            {
                "valido": True,
                "transcripcion": "Gemi, ve a la dirección contraria de adelante",
                "codigo": "2",
                "duracion_ms": 750,
            },
            proveedor="gemini",
            modelo="gemini-2.5-flash",
            latencia_ms=40,
            requerir_wake_word=True,
        )
        self.assertTrue(r_opuesto.valido)
        self.assertEqual(r_opuesto.codigo, "2")
        self.assertEqual(r_opuesto.nombre_comando, "RETROCEDER")

        r_gemi_neg = validar_y_normalizar_propuesta(
            {"valido": True, "transcripcion": "Gemi, no avances", "codigo": "1", "duracion_ms": 750},
            proveedor="gemini",
            modelo="gemini-2.5-flash",
            latencia_ms=40,
            requerir_wake_word=True,
        )
        self.assertFalse(r_gemi_neg.valido)


if __name__ == "__main__":
    unittest.main()
