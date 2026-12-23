"""
Sincronizador automatico del Buzon Web 24/7 de Reclutamiento (cPanel -> ERP).
- Si el ERP estuvo apagado (laptop o corte de luz/internet en el rancho),
  las solicitudes quedaron en cola segura en cPanel.
- Este modulo las descarga automaticamente cada N segundos (y bajo demanda desde RH),
  las registra con las mismas reglas de CURP/reingreso del ERP, y confirma (ACK) al buzon.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging
from typing import Any, Dict, List, Optional

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal

logger = logging.getLogger("agro.rh.buzon_sync")


class _DummyClient:
    host = "buzon-sync"


class _DummyRequest:
    client = _DummyClient()


_SYNC_STATE: Dict[str, Any] = {
    "configurado": False,
    "buzon_url": None,
    "ultimo_intento_en": None,
    "ultima_sincronizacion_ok_en": None,
    "ultimo_resultado": None,
    "ultimo_error": None,
}


def get_buzon_sync_status() -> Dict[str, Any]:
    return {
        **_SYNC_STATE,
        "configurado": bool(settings.rh_buzon_url and settings.rh_buzon_secret),
        "buzon_url": settings.rh_buzon_url,
        "intervalo_segundos": settings.rh_buzon_sync_interval_seconds,
    }


async def sincronizar_buzon_web(
    db: AsyncSession,
    *,
    buzon_url: Optional[str] = None,
    buzon_secret: Optional[str] = None,
    http_client: Optional[httpx.AsyncClient] = None,
) -> Dict[str, Any]:
    """Descarga solicitudes pendientes del buzon cPanel, las inserta en el ERP y envia ACK."""
    from app.modules.rh_reclutamiento.router import (
        PublicSolicitudIn,
        crear_solicitud_empleo_publica,
    )

    url = (buzon_url or settings.rh_buzon_url or "").strip()
    secret = (buzon_secret or settings.rh_buzon_secret or "").strip()
    now_iso = datetime.now(timezone.utc).isoformat()
    _SYNC_STATE["ultimo_intento_en"] = now_iso

    if not url or not secret:
        res = {
            "configurado": False,
            "descargadas": 0,
            "confirmadas": 0,
            "pendientes_restantes": 0,
            "errores": [],
            "mensaje": "Buzon Web 24/7 no configurado (RH_BUZON_URL / RH_BUZON_SECRET vacios).",
        }
        _SYNC_STATE["ultimo_resultado"] = res
        return res

    headers = {"X-Buzon-Secret": secret, "Accept": "application/json"}
    own_client = http_client is None
    client = http_client or httpx.AsyncClient(timeout=12.0)

    try:
        pull_resp = await client.get(f"{url}?action=pull", headers=headers)
        if pull_resp.status_code != 200:
            err_msg = f"Buzon respondio HTTP {pull_resp.status_code}"
            _SYNC_STATE["ultimo_error"] = err_msg
            return {
                "configurado": True,
                "descargadas": 0,
                "confirmadas": 0,
                "pendientes_restantes": 0,
                "errores": [err_msg],
                "mensaje": err_msg,
            }

        data = pull_resp.json()
        pendientes: List[Dict[str, Any]] = data.get("pendientes") or []
        acks: List[Dict[str, str]] = []
        errores: List[str] = []
        folios_creados: List[str] = []

        valid_fields = set(PublicSolicitudIn.model_fields.keys())

        for item in pendientes:
            qid = str(item.get("queue_id") or "")
            raw_payload = dict(item.get("payload") or {})
            canal = str(item.get("canal_origen") or raw_payload.get("canal_origen") or "WEB_NFA")
            clean_payload = {k: v for k, v in raw_payload.items() if k in valid_fields}
            clean_payload.setdefault("canal_origen", canal)

            try:
                sol_in = PublicSolicitudIn(**clean_payload)
                created = await crear_solicitud_empleo_publica(
                    request=_DummyRequest(),  # type: ignore[arg-type]
                    data=sol_in,
                    origen=canal,
                    db=db,
                )
                erp_folio = str(created.get("folio") or "")
                folios_creados.append(erp_folio)
                if qid:
                    acks.append({"queue_id": qid, "erp_folio": erp_folio})
            except Exception as exc:
                await db.rollback()
                errores.append(f"{qid}: {exc}")

        confirmadas = 0
        pendientes_restantes = max(0, len(pendientes) - len(acks))
        if acks:
            ack_resp = await client.post(
                f"{url}?action=ack",
                headers={**headers, "Content-Type": "application/json"},
                json={"ack": acks},
            )
            if ack_resp.status_code == 200:
                ack_data = ack_resp.json()
                confirmadas = int(ack_data.get("confirmadas", len(acks)))
                pendientes_restantes = int(ack_data.get("pendientes_restantes", pendientes_restantes))

        res = {
            "configurado": True,
            "descargadas": len(acks),
            "confirmadas": confirmadas,
            "folios": folios_creados,
            "pendientes_restantes": pendientes_restantes,
            "errores": errores,
            "mensaje": (
                f"Sincronizadas {len(acks)} solicitud(es) desde el Buzón Web 24/7."
                if acks
                else "Sin solicitudes pendientes en el Buzón Web 24/7."
            ),
        }
        _SYNC_STATE["ultima_sincronizacion_ok_en"] = now_iso
        _SYNC_STATE["ultimo_error"] = None if not errores else "; ".join(errores[:3])
        _SYNC_STATE["ultimo_resultado"] = res
        return res
    except Exception as exc:
        err_msg = f"No se pudo conectar al Buzón Web 24/7: {exc}"
        _SYNC_STATE["ultimo_error"] = err_msg
        logger.warning(err_msg)
        return {
            "configurado": True,
            "descargadas": 0,
            "confirmadas": 0,
            "pendientes_restantes": 0,
            "errores": [err_msg],
            "mensaje": err_msg,
        }
    finally:
        if own_client:
            await client.aclose()


async def buzon_background_loop() -> None:
    """Bucle en segundo plano que baja solicitudes pendientes cada N segundos."""
    interval = max(30, int(settings.rh_buzon_sync_interval_seconds or 120))
    await asyncio.sleep(10)
    while True:
        if settings.rh_buzon_url and settings.rh_buzon_secret:
            try:
                async with AsyncSessionLocal() as db:
                    res = await sincronizar_buzon_web(db)
                    if res.get("descargadas"):
                        logger.info("Buzon 24/7 sync: %s", res["mensaje"])
            except Exception as exc:
                logger.warning("Error en ciclo de sincronizacion buzon 24/7: %s", exc)
        await asyncio.sleep(interval)
