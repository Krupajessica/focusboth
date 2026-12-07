"""Unit tests for the pure ETL functions.  Run: python -m pytest analytics/tests -q"""
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from etl import annualize, fiscal_quarter, normalize_employer, normalize_soc, normalize_state  # noqa: E402


def test_employer_suffixes_and_punctuation_merge():
    assert normalize_employer("Stripe, Inc.") == normalize_employer("STRIPE INC") == "STRIPE"
    assert normalize_employer("Robinhood Markets, Inc.") == "ROBINHOOD MARKETS"
    assert normalize_employer("Anthropic, PBC") == "ANTHROPIC"


def test_employer_dba_clause_removed():
    assert normalize_employer("Formagrid, Inc. (d/b/a Airtable)") == "FORMAGRID"
    assert normalize_employer("Formagrid, Inc. ") == "FORMAGRID"
    assert normalize_employer("Acme LLC DBA Widgets") == "ACME"


def test_employer_non_string():
    assert normalize_employer(None) == ""
    assert normalize_employer(float("nan")) == ""


def test_soc():
    assert normalize_soc("15-1252.00") == "15-1252"
    assert normalize_soc("151252") == "15-1252"
    assert normalize_soc("15-12") == ""


def test_state():
    assert normalize_state("California") == "CA"
    assert normalize_state(" ny ") == "NY"
    assert normalize_state("Atlantis") == ""


def test_annualize_units():
    assert annualize("50", "Hour") == 50 * 2080
    assert annualize("$120,000.00", "Year") == 120000
    assert annualize("10000", "Month") == 120000
    assert np.isnan(annualize("abc", "Year"))
    assert np.isnan(annualize("100", "Fortnightly"))


def test_fiscal_quarter_starts_in_october():
    d = pd.Series(pd.to_datetime(["2025-09-30", "2025-10-01", "2026-01-15", "2026-06-30"]))
    assert fiscal_quarter(d).tolist() == ["FY2025Q4", "FY2026Q1", "FY2026Q2", "FY2026Q3"]
