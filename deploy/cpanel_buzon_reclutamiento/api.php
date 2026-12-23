<?php
/**
 * Buzon Inteligente 24/7 de Reclutamiento (Store-and-Forward) para cPanel.
 * - Si el ERP (laptop / servidor del rancho) esta EN LINEA: entrega en tiempo real.
 * - Si el ERP esta APAGADO o sin internet: guarda copia segura en cola pendiente
 *   y el ERP la descarga automaticamente al volver a encenderse.
 */

declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate');

$configPath = __DIR__ . '/config.php';
$config = file_exists($configPath)
    ? require $configPath
    : require __DIR__ . '/config.example.php';

$storageDir = __DIR__ . '/storage';
if (!is_dir($storageDir)) {
    @mkdir($storageDir, 0750, true);
}

$ERP_BASE = rtrim((string)($config['erp_public_base'] ?? 'https://empleos.nfamexico.com'), '/');
$SECRET = (string)($config['buzon_secret'] ?? '');
$NOTIFY_EMAIL = (string)($config['notify_email'] ?? '');
$TIMEOUT = max(2, (int)($config['erp_timeout_seconds'] ?? 4));

$PENDIENTES_FILE = $storageDir . '/pendientes.json';
$SINCRONIZADAS_FILE = $storageDir . '/sincronizadas.json';
$RESPALDO_FILE = $storageDir . '/respaldo_historico.jsonl';
$VACANTES_CACHE_FILE = $storageDir . '/vacantes_cache.json';
$VACANTES_DEFAULT_FILE = __DIR__ . '/vacantes_default.json';

function json_out(int $status, array $payload): void {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function get_header_secret(): string {
    if (!empty($_SERVER['HTTP_X_BUZON_SECRET'])) {
        return trim((string)$_SERVER['HTTP_X_BUZON_SECRET']);
    }
    if (function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            if (strtolower((string)$k) === 'x-buzon-secret') {
                return trim((string)$v);
            }
        }
    }
    return '';
}

function require_secret(string $expected): void {
    $provided = get_header_secret();
    if ($expected === '' || $expected === 'REEMPLAZAR_CON_LLAVE_SEGURA' || !hash_equals($expected, $provided)) {
        json_out(403, ['detail' => 'Acceso no autorizado al buzon.']);
    }
}

function read_json_array(string $path): array {
    if (!file_exists($path)) {
        return [];
    }
    $raw = @file_get_contents($path);
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function write_json_array(string $path, array $data): void {
    $fp = fopen($path, 'c+');
    if ($fp === false) {
        return;
    }
    if (flock($fp, LOCK_EX)) {
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, json_encode(array_values($data), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT));
        fflush($fp);
        flock($fp, LOCK_UN);
    }
    fclose($fp);
}

function append_backup_jsonl(string $path, array $record): void {
    $line = json_encode($record, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
    @file_put_contents($path, $line, FILE_APPEND | LOCK_EX);
}

function http_call(string $method, string $url, ?array $body, int $timeout): array {
    $payload = $body !== null ? json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null;

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_TIMEOUT, $timeout);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, min(3, $timeout));
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false);
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
        $headers = ['Accept: application/json'];
        if ($method === 'POST') {
            curl_setopt($ch, CURLOPT_POST, true);
            curl_setopt($ch, CURLOPT_POSTFIELDS, $payload ?? '{}');
            $headers[] = 'Content-Type: application/json';
        }
        curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
        $resp = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        if ($resp === false || $code === 0) {
            return ['ok' => false, 'status' => 0, 'data' => null, 'error' => $err ?: 'unreachable'];
        }
        $decoded = json_decode((string)$resp, true);
        return ['ok' => ($code >= 200 && $code < 300), 'status' => $code, 'data' => is_array($decoded) ? $decoded : null, 'error' => null];
    }

    $opts = [
        'http' => [
            'method' => $method,
            'timeout' => $timeout,
            'ignore_errors' => true,
            'header' => "Accept: application/json\r\n" . ($method === 'POST' ? "Content-Type: application/json\r\n" : ''),
            'content' => $payload ?? '',
        ],
    ];
    $ctx = stream_context_create($opts);
    $resp = @file_get_contents($url, false, $ctx);
    if ($resp === false) {
        return ['ok' => false, 'status' => 0, 'data' => null, 'error' => 'unreachable'];
    }
    $code = 0;
    if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) {
        $code = (int)$m[1];
    }
    $decoded = json_decode($resp, true);
    return ['ok' => ($code >= 200 && $code < 300), 'status' => $code, 'data' => is_array($decoded) ? $decoded : null, 'error' => null];
}

function norm_upper(string $v): string {
    $v = trim(preg_replace('/\s+/', ' ', $v) ?? '');
    return function_exists('mb_strtoupper') ? mb_strtoupper($v, 'UTF-8') : strtoupper($v);
}

$action = strtolower(trim((string)($_GET['action'] ?? '')));

// --------------------------------------------------------------------------
// 1. VACANTES (intenta ERP en vivo; si esta apagado, usa cache / catalogo base)
// --------------------------------------------------------------------------
if ($action === 'vacantes') {
    $live = http_call('GET', $ERP_BASE . '/api/v1/public/rh/vacantes', null, min(3, $TIMEOUT));
    if ($live['ok'] && is_array($live['data']) && !empty($live['data']['vacantes'])) {
        @file_put_contents($VACANTES_CACHE_FILE, json_encode($live['data'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
        $out = $live['data'];
        $out['fuente'] = 'ERP_EN_VIVO';
        json_out(200, $out);
    }
    if (file_exists($VACANTES_CACHE_FILE)) {
        $cached = json_decode((string)file_get_contents($VACANTES_CACHE_FILE), true);
        if (is_array($cached) && !empty($cached['vacantes'])) {
            $cached['fuente'] = 'CACHE_RESPALDO';
            json_out(200, $cached);
        }
    }
    $fallback = file_exists($VACANTES_DEFAULT_FILE)
        ? json_decode((string)file_get_contents($VACANTES_DEFAULT_FILE), true)
        : ['count' => 0, 'vacantes' => []];
    $fallback['fuente'] = 'CATALOGO_BASE';
    json_out(200, $fallback);
}

// --------------------------------------------------------------------------
// 2. SUBMIT SOLICITUD (entrega en vivo al ERP; si esta apagado, encola 24/7)
// --------------------------------------------------------------------------
if ($action === 'submit' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $raw = file_get_contents('php://input');
    $body = json_decode((string)$raw, true);
    if (!is_array($body)) {
        json_out(400, ['detail' => 'Solicitud JSON invalida.']);
    }

    $nombre = norm_upper((string)($body['nombre'] ?? ''));
    $apPat = norm_upper((string)($body['apellido_paterno'] ?? ''));
    $apMat = norm_upper((string)($body['apellido_materno'] ?? ''));
    $curp = strtoupper(preg_replace('/\s+/', '', (string)($body['curp'] ?? '')) ?? '');
    $telefono = trim((string)($body['telefono_whatsapp'] ?? $body['telefono'] ?? ''));
    $puestoId = (int)($body['puesto_id'] ?? 0);

    if (strlen($nombre) < 2 || strlen($apPat) < 2) {
        json_out(422, ['detail' => 'Captura tu Nombre(s) y Apellido paterno por separado (minimo 2 letras).']);
    }
    if (!preg_match('/^[A-Z]{4}\d{6}[HM][A-Z]{5}[0-9A-Z]\d$/', $curp)) {
        json_out(422, ['detail' => 'CURP invalida. Debe tener 18 caracteres con formato oficial mexicano.']);
    }
    if (strlen(preg_replace('/\D+/', '', $telefono) ?? '') < 7) {
        json_out(422, ['detail' => 'Ingresa un numero de telefono o WhatsApp valido (minimo 7 digitos).']);
    }
    if ($puestoId <= 0) {
        json_out(422, ['detail' => 'Selecciona un puesto de interes.']);
    }

    $body['nombre'] = $nombre;
    $body['apellido_paterno'] = $apPat;
    $body['apellido_materno'] = $apMat !== '' ? $apMat : null;
    $body['nombre_completo'] = trim($nombre . ' ' . $apPat . ($apMat !== '' ? ' ' . $apMat : ''));
    $body['curp'] = $curp;
    $body['telefono'] = $telefono;
    $body['telefono_whatsapp'] = $telefono;
    $body['puesto_id'] = $puestoId;

    $origen = trim((string)($body['canal_origen'] ?? $_GET['origen'] ?? 'WEB_NFA'));
    $qs = $origen !== '' ? ('?origen=' . rawurlencode($origen)) : '';
    $receivedAt = gmdate('Y-m-d\TH:i:s\Z');

    // Intento 1: Entrega en tiempo real al ERP
    $live = http_call('POST', $ERP_BASE . '/api/v1/public/rh/solicitud-empleo' . $qs, $body, $TIMEOUT);

    // Si el ERP respondio con error de validacion del usuario (400/422), devolvemos ese mensaje tal cual
    if ($live['status'] === 400 || $live['status'] === 422 || $live['status'] === 404) {
        json_out($live['status'], $live['data'] ?? ['detail' => 'Revisa los datos capturados e intenta de nuevo.']);
    }

    if ($live['ok'] && is_array($live['data']) && !empty($live['data']['folio'])) {
        append_backup_jsonl($RESPALDO_FILE, [
            'recibido_en' => $receivedAt,
            'modo' => 'EN_VIVO',
            'erp_folio' => $live['data']['folio'],
            'curp' => $curp,
            'nombre_completo' => $body['nombre_completo'],
            'telefono' => $telefono,
            'empresa_preferida' => $body['empresa_preferida'] ?? 'AMBAS',
            'canal_origen' => $origen,
        ]);
        $resp = $live['data'];
        $resp['sincronizado'] = true;
        json_out(201, $resp);
    }

    // Intento 2: ERP apagado o sin conexion -> guardar en cola pendiente 24/7
    $queueId = 'WEB-' . date('Y') . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
    $item = [
        'queue_id' => $queueId,
        'recibido_en' => $receivedAt,
        'canal_origen' => $origen,
        'payload' => $body,
    ];

    $pendientes = read_json_array($PENDIENTES_FILE);
    $pendientes[] = $item;
    write_json_array($PENDIENTES_FILE, $pendientes);

    append_backup_jsonl($RESPALDO_FILE, [
        'recibido_en' => $receivedAt,
        'modo' => 'COLA_PENDIENTE',
        'queue_id' => $queueId,
        'curp' => $curp,
        'nombre_completo' => $body['nombre_completo'],
        'telefono' => $telefono,
        'empresa_preferida' => $body['empresa_preferida'] ?? 'AMBAS',
        'canal_origen' => $origen,
    ]);

    // Aviso ligero por correo a RH (no bloquea ni falla si mail() no esta habilitado)
    if ($NOTIFY_EMAIL !== '') {
        $subj = "[Buzon 24/7 RH] Nueva solicitud pendiente {$queueId} - {$body['nombre_completo']}";
        $msg = "Nueva solicitud recibida en el buzon 24/7 (se sincronizara automaticamente al encender el ERP):\n\n"
            . "Folio temporal: {$queueId}\n"
            . "Nombre: {$body['nombre_completo']}\n"
            . "CURP: {$curp}\n"
            . "WhatsApp/Tel: {$telefono}\n"
            . "Empresa: " . ($body['empresa_preferida'] ?? 'AMBAS') . "\n"
            . "Area: " . ($body['area_interes'] ?? '') . "\n"
            . "Origen: {$origen}\n";
        @mail($NOTIFY_EMAIL, $subj, $msg, "From: no-reply@nfamexico.com\r\nContent-Type: text/plain; charset=UTF-8\r\n");
    }

    json_out(201, [
        'id' => $queueId,
        'folio' => $queueId,
        'canal_origen' => $origen,
        'estado' => 'RECIBIDA_EN_BUZON',
        'puesto_nombre' => (string)($body['_puesto_nombre'] ?? 'Vacante seleccionada'),
        'sincronizado' => false,
        'mensaje' => 'Tu solicitud fue recibida y guardada correctamente. Nuestro equipo de Recursos Humanos la revisara y te contactara por WhatsApp.',
    ]);
}

// --------------------------------------------------------------------------
// 3. CONSULTA DE FOLIO (ERP en vivo o cola local)
// --------------------------------------------------------------------------
if ($action === 'status') {
    $folio = strtoupper(trim((string)($_GET['folio'] ?? '')));
    if ($folio === '') {
        json_out(400, ['detail' => 'Indica tu folio para consultar.']);
    }

    if (strpos($folio, 'WEB-') === 0) {
        foreach (read_json_array($SINCRONIZADAS_FILE) as $s) {
            if (($s['queue_id'] ?? '') === $folio) {
                json_out(200, [
                    'folio' => $s['erp_folio'] ?? $folio,
                    'estado' => 'REGISTRADA_EN_RH',
                    'area_interes' => $s['area_interes'] ?? '',
                    'puesto_nombre' => $s['puesto_nombre'] ?? '',
                    'canal_origen' => $s['canal_origen'] ?? '',
                    'creado_en' => $s['recibido_en'] ?? '',
                ]);
            }
        }
        foreach (read_json_array($PENDIENTES_FILE) as $p) {
            if (($p['queue_id'] ?? '') === $folio) {
                json_out(200, [
                    'folio' => $folio,
                    'estado' => 'RECIBIDA_EN_BUZON',
                    'area_interes' => $p['payload']['area_interes'] ?? '',
                    'puesto_nombre' => $p['payload']['_puesto_nombre'] ?? 'Vacante seleccionada',
                    'canal_origen' => $p['canal_origen'] ?? '',
                    'creado_en' => $p['recibido_en'] ?? '',
                ]);
            }
        }
        json_out(404, ['detail' => 'Folio no encontrado.']);
    }

    $live = http_call('GET', $ERP_BASE . '/api/v1/public/rh/solicitud-empleo/' . rawurlencode($folio), null, min(3, $TIMEOUT));
    if ($live['ok'] && is_array($live['data'])) {
        json_out(200, $live['data']);
    }
    if ($live['status'] === 404) {
        json_out(404, ['detail' => 'Folio no encontrado.']);
    }
    json_out(503, ['detail' => 'El sistema de consulta en vivo esta en mantenimiento temporal; intenta de nuevo en unos minutos.']);
}

// --------------------------------------------------------------------------
// 4. PULL (solo ERP con X-Buzon-Secret): descarga cola pendiente
// --------------------------------------------------------------------------
if ($action === 'pull') {
    require_secret($SECRET);
    $pendientes = read_json_array($PENDIENTES_FILE);
    $sincronizadas = read_json_array($SINCRONIZADAS_FILE);
    json_out(200, [
        'count' => count($pendientes),
        'sincronizadas_total' => count($sincronizadas),
        'pendientes' => $pendientes,
    ]);
}

// --------------------------------------------------------------------------
// 5. ACK (solo ERP con X-Buzon-Secret): confirma bajada y mueve a sincronizadas
// --------------------------------------------------------------------------
if ($action === 'ack' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    require_secret($SECRET);
    $body = json_decode((string)file_get_contents('php://input'), true);
    $acks = is_array($body['ack'] ?? null) ? $body['ack'] : [];
    $ackMap = [];
    foreach ($acks as $a) {
        if (!empty($a['queue_id'])) {
            $ackMap[(string)$a['queue_id']] = (string)($a['erp_folio'] ?? '');
        }
    }

    $pendientes = read_json_array($PENDIENTES_FILE);
    $sincronizadas = read_json_array($SINCRONIZADAS_FILE);
    $restantes = [];
    $confirmadas = 0;

    foreach ($pendientes as $item) {
        $qid = (string)($item['queue_id'] ?? '');
        if (isset($ackMap[$qid])) {
            $sincronizadas[] = [
                'queue_id' => $qid,
                'erp_folio' => $ackMap[$qid],
                'recibido_en' => $item['recibido_en'] ?? '',
                'sincronizado_en' => gmdate('Y-m-d\TH:i:s\Z'),
                'canal_origen' => $item['canal_origen'] ?? '',
                'area_interes' => $item['payload']['area_interes'] ?? '',
                'puesto_nombre' => $item['payload']['_puesto_nombre'] ?? '',
            ];
            $confirmadas++;
        } else {
            $restantes[] = $item;
        }
    }

    write_json_array($PENDIENTES_FILE, $restantes);
    write_json_array($SINCRONIZADAS_FILE, array_slice($sincronizadas, -1000));

    json_out(200, [
        'confirmadas' => $confirmadas,
        'pendientes_restantes' => count($restantes),
    ]);
}

// --------------------------------------------------------------------------
// 6. HEALTH
// --------------------------------------------------------------------------
if ($action === 'health') {
    json_out(200, ['ok' => true, 'service' => 'buzon-reclutamiento-24-7']);
}

json_out(404, ['detail' => 'Accion no valida.']);
