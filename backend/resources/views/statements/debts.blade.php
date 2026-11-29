<!DOCTYPE html>
<html lang="sw">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Orodha ya Madeni — {{ $shop['name'] ?? 'Shop' }}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: #111; margin: 16px; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  .meta { color: #444; margin-bottom: 14px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
  th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f3f3f3; }
  .num { text-align: right; white-space: nowrap; }
  .pay { font-size: 11px; color: #333; margin: 2px 0; }
  .actions { margin: 12px 0; }
  @media print {
    .actions { display: none; }
    body { margin: 8mm; }
  }
</style>
</head>
<body>
<div class="actions">
  <button type="button" onclick="window.print()">Chapisha</button>
</div>
<h1>{{ $shop['name'] ?? 'Shop' }} — Madeni ya Wateja</h1>
<div class="meta">Imetolewa: {{ $generated_at }} · Jumla iliyo wazi: TZS {{ number_format($open_total, 0) }}</div>
<table>
  <thead>
    <tr>
      <th>Mteja</th>
      <th>Tarehe</th>
      <th>Mwisho</th>
      <th>Hali</th>
      <th class="num">Kiasi</th>
      <th class="num">Limelipwa</th>
      <th class="num">Baki</th>
      <th>Malipo / Risiti</th>
    </tr>
  </thead>
  <tbody>
  @forelse ($rows as $row)
    <tr>
      <td>
        <strong>{{ $row['customer'] }}</strong>
        @if (!empty($row['phone']))<br><span style="color:#555">{{ $row['phone'] }}</span>@endif
        @if (!empty($row['note']))<br><em>{{ $row['note'] }}</em>@endif
      </td>
      <td>{{ $row['created_at'] ?? '—' }}</td>
      <td>{{ $row['due_date'] ?? '—' }}</td>
      <td>{{ $row['status'] }}</td>
      <td class="num">{{ number_format($row['amount'], 0) }}</td>
      <td class="num">{{ number_format($row['paid'], 0) }}</td>
      <td class="num"><strong>{{ number_format($row['balance'], 0) }}</strong></td>
      <td>
        @forelse ($row['payments'] as $p)
          <div class="pay">
            {{ $p['paid_at'] ?? '—' }} · {{ number_format($p['amount'], 0) }} · {{ $p['method'] ?? '—' }}
            @if (!empty($p['receipt']))
              · <a href="{{ $p['receipt'] }}" target="_blank">Risiti</a>
            @endif
          </div>
        @empty
          <span style="color:#888">Hakuna malipo</span>
        @endforelse
      </td>
    </tr>
  @empty
    <tr><td colspan="8">Hakuna madeni</td></tr>
  @endforelse
  </tbody>
</table>
</body>
</html>
