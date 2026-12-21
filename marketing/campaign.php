<?php
// Only exposed through Superi's authenticated Caddy route.
header('Content-Type: application/json');
header('Cache-Control: no-store');
function fail(int $code): never {
    http_response_code($code);
    exit('{"error":"Campaign setting unavailable"}');
}
if ($_SERVER['REQUEST_URI'] !== '/api/allonssy/campaigns') fail(404);
if (empty($_SERVER['HTTP_X_SUPERI_USER'])) fail(403);
$file = '/state/enabled';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (($_SERVER['HTTP_ORIGIN'] ?? '') !== 'https://superi.tradister.com' ||
        ($_SERVER['CONTENT_TYPE'] ?? '') !== 'application/json') fail(403);
    $input = json_decode(file_get_contents('php://input'), true);
    if ($input !== ["action" => "status"]) {
        if (!is_bool($input['enabled'] ?? null)) fail(400);
        $value = $input['enabled'] ? '1' : '0';
        if (file_put_contents($file.'.tmp', $value) !== 1 ||
            !rename($file.'.tmp', $file)) fail(500);
    }
} elseif ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    fail(405);
}
$state = file_get_contents($file);
if (!in_array($state, ['0','1'], true)) fail(503);
echo json_encode(['enabled' => $state === '1']);
