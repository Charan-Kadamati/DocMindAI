"""Multi-provider LLM client supporting Google Gemini, OpenAI (ChatGPT), Anthropic (Claude), and custom OpenAI-compatible APIs."""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from typing import Optional

import httpx
from google import genai
from google.genai import errors as genai_errors
from google.genai import types

logger = logging.getLogger("documind.llm")

SUPPORTED_PROVIDERS = frozenset({"gemini", "openai", "anthropic", "openai_compatible"})


class LLMError(RuntimeError):
    """Base error for LLM generation failures."""

    status_code: int = 502


class MissingAPIKeyError(LLMError):
    status_code = 503


class QuotaExhaustedError(LLMError):
    status_code = 429


class LLMTimeoutError(LLMError):
    status_code = 504


class LLMServiceError(LLMError):
    status_code = 502


@dataclass(frozen=True)
class LLMGenerationResult:
    text: str
    model: str
    llm_time_ms: float
    provider: str = "gemini"


def _map_http_status_error(provider_label: str, status_code: int, detail: str) -> LLMError:
    lower = detail.lower()
    if status_code in (401, 403) or "invalid api key" in lower or "incorrect api key" in lower:
        return MissingAPIKeyError(f"{provider_label} rejected the provided API key ({status_code}).")
    if status_code == 429 or "rate limit" in lower or "quota" in lower or "credit" in lower:
        return QuotaExhaustedError(f"{provider_label} rate limit or quota exceeded: {detail}")
    if status_code in (408, 504):
        return LLMTimeoutError(f"{provider_label} request timed out ({status_code}).")
    return LLMServiceError(f"{provider_label} error ({status_code}): {detail}")


class GeminiLLMClient:
    """Unified LLM client defaulting to server-side Google Gemini with optional per-request BYOK providers."""

    def __init__(
        self,
        api_key: str,
        model_name: str = "gemini-3.5-flash-lite",
        timeout_seconds: int = 30,
    ) -> None:
        self.api_key = api_key.strip()
        self.model_name = model_name
        self.timeout_seconds = timeout_seconds
        self._default_gemini_client: genai.Client | None = None

    @property
    def is_configured(self) -> bool:
        return bool(self.api_key and self.api_key != "your_gemini_api_key_here")

    def _get_gemini_client(self, custom_api_key: Optional[str] = None) -> genai.Client:
        effective_key = (custom_api_key or "").strip() or self.api_key
        if not effective_key or effective_key == "your_gemini_api_key_here":
            raise MissingAPIKeyError(
                "Gemini API key is not configured. Add GEMINI_API_KEY in .env or provide a custom key in Model Settings."
            )
        if custom_api_key and custom_api_key.strip():
            return genai.Client(
                api_key=effective_key,
                http_options=types.HttpOptions(timeout=self.timeout_seconds * 1000),
            )
        if self._default_gemini_client is None:
            self._default_gemini_client = genai.Client(
                api_key=effective_key,
                http_options=types.HttpOptions(timeout=self.timeout_seconds * 1000),
            )
        return self._default_gemini_client

    def _generate_gemini(
        self,
        system_instruction: str,
        prompt: str,
        model_name: str,
        custom_api_key: Optional[str],
        temperature: float,
        max_output_tokens: int,
    ) -> LLMGenerationResult:
        client = self._get_gemini_client(custom_api_key)
        t0 = time.perf_counter()

        try:
            response = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    temperature=temperature,
                    max_output_tokens=max_output_tokens,
                ),
            )
        except genai_errors.APIError as exc:
            msg = str(exc)
            code = getattr(exc, "code", None)
            logger.warning("Gemini APIError (code=%s): %s", code, msg)
            if code == 429 or "quota" in msg.lower() or "resource_exhausted" in msg.lower():
                raise QuotaExhaustedError(
                    "Gemini API quota or rate limit reached. Check your billing/quota or switch models."
                ) from exc
            if code in (401, 403) or "api key" in msg.lower() or "api_key" in msg.lower():
                raise MissingAPIKeyError(
                    "Gemini API rejected the API key. Verify your key in .env or Model Settings."
                ) from exc
            if code in (408, 504) or "timeout" in msg.lower():
                raise LLMTimeoutError(
                    f"Gemini API request timed out after {self.timeout_seconds}s."
                ) from exc
            raise LLMServiceError(f"Gemini API request failed: {msg}") from exc
        except TimeoutError as exc:
            raise LLMTimeoutError(
                f"Gemini API request timed out after {self.timeout_seconds}s."
            ) from exc
        except Exception as exc:
            if "timeout" in str(exc).lower():
                raise LLMTimeoutError(
                    f"Gemini API request timed out after {self.timeout_seconds}s."
                ) from exc
            raise LLMServiceError(f"Unexpected Gemini communication error: {exc}") from exc

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        answer_text = (getattr(response, "text", None) or "").strip()
        if not answer_text:
            raise LLMServiceError("Gemini API returned an empty response.")

        return LLMGenerationResult(
            text=answer_text,
            model=model_name,
            llm_time_ms=elapsed_ms,
            provider="gemini",
        )

    def _generate_openai_compatible(
        self,
        provider: str,
        system_instruction: str,
        prompt: str,
        model_name: str,
        api_key: str,
        base_url: Optional[str],
        temperature: float,
        max_output_tokens: int,
    ) -> LLMGenerationResult:
        clean_key = api_key.strip()
        if provider == "openai" and not clean_key:
            raise MissingAPIKeyError("OpenAI API key is required when using ChatGPT models.")

        target_base = (base_url or "https://api.openai.com/v1").strip().rstrip("/")
        if not (target_base.startswith("https://") or target_base.startswith("http://")):
            raise LLMServiceError("Custom API base URL must start with http:// or https://.")

        url = f"{target_base}/chat/completions"
        headers = {"Content-Type": "application/json"}
        if clean_key:
            headers["Authorization"] = f"Bearer {clean_key}"

        payload = {
            "model": model_name,
            "messages": [
                {"role": "system", "content": system_instruction},
                {"role": "user", "content": prompt},
            ],
            "temperature": temperature,
            "max_tokens": max_output_tokens,
        }

        t0 = time.perf_counter()
        try:
            with httpx.Client(timeout=self.timeout_seconds) as client:
                resp = client.post(url, headers=headers, json=payload)
        except httpx.TimeoutException as exc:
            raise LLMTimeoutError(f"{provider} request timed out after {self.timeout_seconds}s.") from exc
        except httpx.RequestError as exc:
            raise LLMServiceError(f"Failed to reach {provider} endpoint: {exc}") from exc

        if resp.status_code >= 400:
            err_msg = resp.text[:300]
            try:
                data = resp.json()
                err_msg = str(data.get("error", {}).get("message") or data.get("detail") or err_msg)
            except Exception:
                pass
            raise _map_http_status_error(provider.title(), resp.status_code, err_msg)

        data = resp.json()
        choices = data.get("choices") or []
        content = ""
        if choices:
            content = (choices[0].get("message", {}).get("content") or "").strip()
        if not content:
            raise LLMServiceError(f"{provider} returned an empty response.")

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return LLMGenerationResult(
            text=content,
            model=model_name,
            llm_time_ms=elapsed_ms,
            provider=provider,
        )

    def _generate_anthropic(
        self,
        system_instruction: str,
        prompt: str,
        model_name: str,
        api_key: str,
        temperature: float,
        max_output_tokens: int,
    ) -> LLMGenerationResult:
        clean_key = api_key.strip()
        if not clean_key:
            raise MissingAPIKeyError("Anthropic API key is required when using Claude models.")

        url = "https://api.anthropic.com/v1/messages"
        headers = {
            "Content-Type": "application/json",
            "x-api-key": clean_key,
            "anthropic-version": "2023-06-01",
        }
        payload = {
            "model": model_name,
            "system": system_instruction,
            "messages": [{"role": "user", "content": prompt}],
            "temperature": temperature,
            "max_tokens": max_output_tokens,
        }

        t0 = time.perf_counter()
        try:
            with httpx.Client(timeout=self.timeout_seconds) as client:
                resp = client.post(url, headers=headers, json=payload)
        except httpx.TimeoutException as exc:
            raise LLMTimeoutError(f"Anthropic request timed out after {self.timeout_seconds}s.") from exc
        except httpx.RequestError as exc:
            raise LLMServiceError(f"Failed to reach Anthropic API: {exc}") from exc

        if resp.status_code >= 400:
            err_msg = resp.text[:300]
            try:
                data = resp.json()
                err_msg = str(data.get("error", {}).get("message") or err_msg)
            except Exception:
                pass
            raise _map_http_status_error("Anthropic", resp.status_code, err_msg)

        data = resp.json()
        blocks = data.get("content") or []
        text_parts = [b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text"]
        content = "\n".join(text_parts).strip()
        if not content:
            raise LLMServiceError("Anthropic API returned an empty response.")

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return LLMGenerationResult(
            text=content,
            model=model_name,
            llm_time_ms=elapsed_ms,
            provider="anthropic",
        )

    def generate_answer(
        self,
        system_instruction: str,
        prompt: str,
        temperature: float = 0.2,
        max_output_tokens: int = 1500,
        provider: str = "gemini",
        model_override: Optional[str] = None,
        custom_api_key: Optional[str] = None,
        base_url: Optional[str] = None,
    ) -> LLMGenerationResult:
        """Route grounded prompt synthesis to Gemini, OpenAI, Anthropic, or custom OpenAI-compatible API."""
        chosen_provider = (provider or "gemini").strip().lower()
        if chosen_provider not in SUPPORTED_PROVIDERS:
            raise LLMServiceError(f"Unsupported LLM provider '{chosen_provider}'.")

        chosen_model = (model_override or "").strip() or self.model_name

        if chosen_provider == "gemini":
            return self._generate_gemini(
                system_instruction=system_instruction,
                prompt=prompt,
                model_name=chosen_model,
                custom_api_key=custom_api_key,
                temperature=temperature,
                max_output_tokens=max_output_tokens,
            )

        if chosen_provider in ("openai", "openai_compatible"):
            return self._generate_openai_compatible(
                provider=chosen_provider,
                system_instruction=system_instruction,
                prompt=prompt,
                model_name=chosen_model,
                api_key=custom_api_key or "",
                base_url=base_url,
                temperature=temperature,
                max_output_tokens=max_output_tokens,
            )

        return self._generate_anthropic(
            system_instruction=system_instruction,
            prompt=prompt,
            model_name=chosen_model,
            api_key=custom_api_key or "",
            temperature=temperature,
            max_output_tokens=max_output_tokens,
        )
