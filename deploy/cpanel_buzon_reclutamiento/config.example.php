<?php
// Copia este archivo como config.php en cPanel (nunca subir secretos a GitHub).
return [
    // URL publica del tunel Cloudflare hacia tu ERP (laptop hoy, servidor del rancho manana)
    'erp_public_base' => 'https://empleos.nfamexico.com',

    // Llave compartida con RH_BUZON_SECRET del ERP para descargar la cola pendiente
    'buzon_secret' => 'REEMPLAZAR_CON_LLAVE_SEGURA',

    // Correo de aviso opcional cuando el ERP este apagado y entre una solicitud a la cola
    'notify_email' => 'rh@nfamexico.com',

    // Tiempo maximo de espera (segundos) al intentar entregar en vivo al ERP
    'erp_timeout_seconds' => 4,
];
