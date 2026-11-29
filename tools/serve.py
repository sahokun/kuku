"""このチェックアウトを、キャッシュさせずにローカルで配信する（ブラウザ検証用）。

python3 -m http.server はキャッシュの指示を出さないので、Chrome が前に読んだ JS を使い続け、
コードを直したあとの確認が古い JS で動くことがある。すべての応答に Cache-Control: no-store を付けて防ぐ。
127.0.0.1 だけで待ち受け、ほかの端末からは開けない。

使い方: python3 tools/serve.py [ポート]（省略時は 8000）
"""
import functools
import http.server
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_PORT = 8000


class NoStoreHandler(http.server.SimpleHTTPRequestHandler):
    """すべての応答にキャッシュさせない指示を付けて、ファイルを返す。"""

    def end_headers(self):
        """応答の見出しの終わりに Cache-Control: no-store を足す。"""
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


def main():
    """引数のポートで配信を始め、止められるまで待ち受ける。"""
    port = int(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_PORT
    handler = functools.partial(NoStoreHandler, directory=str(ROOT))
    with http.server.ThreadingHTTPServer(('127.0.0.1', port), handler) as server:
        print(f'Serving {ROOT} at http://127.0.0.1:{port}/index.html (no-store)', flush=True)
        server.serve_forever()


if __name__ == '__main__':
    main()
