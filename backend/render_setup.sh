#!/usr/bin/env bash
set -e

python -m nltk.downloader -d /opt/render/nltk_data wordnet omw-1.4
python -m spacy download en_core_web_sm