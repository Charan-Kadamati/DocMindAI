"""Multi-provider LLM client supporting Google Gemini, OpenAI (ChatGPT), Anthropic (Claude), and custom OpenAI-compatible APIs."""

from __future__ import annotations

import json
import logging
import threading
import time
from dataclasses import dataclass
from typing import Iterator, Optional, Tuple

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


def _build_gemini_config(
    model_name: str,
    system_instruction: str,
    temperature: float,
    max_output_tokens: int,
) -> types.GenerateContentConfig:
    """Build Gemini GenerateContentConfig with minimal thinking latency for RAG synthesis."""
    lower_model = model_name.lower()
    thinking_cfg: Optional[types.ThinkingConfig] = None
    if "gemini-3" in lower_model:
        thinking_cfg = types.ThinkingConfig(thinking_level="minimal")
    elif "gemini-2.5" in lower_model:
        thinking_cfg = types.ThinkingConfig(thinking_budget=0)

    kwargs = dict(
        system_instruction=system_instruction,
        temperature=temperature,
        max_output_tokens=max_output_tokens,
        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
    )
    if thinking_cfg is not None:
        kwargs["thinking_config"] = thinking_cfg
    return types.GenerateContentConfig(**kwargs)


def _is_transient_gemini_error(exc: Exception) -> bool:
    code = getattr(exc, "code", None)
    msg = str(exc).lower()
    return code in (500, 502, 503, 504) or "unavailable" in msg or "high demand" in msg


def _translate_gemini_exception(exc: Exception, timeout_seconds: int) -> LLMError:
    if isinstance(exc, genai_errors.APIError):
        msg = str(exc)
        code = getattr(exc, "code", None)
        logger.warning("Gemini APIError (code=%s): %s", code, msg)
        if code == 429 or "quota" in msg.lower() or "resource_exhausted" in msg.lower():
            return QuotaExhaustedError(
                "Gemini API quota or rate limit reached. Check your billing/quota or switch models."
            )
        if code in (401, 403) or "api key" in msg.lower() or "api_key" in msg.lower():
            return MissingAPIKeyError(
                "Gemini API rejected the API key. Verify your key in .env or Model Settings."
            )
        if code in (408, 504) or "timeout" in msg.lower():
            return LLMTimeoutError(f"Gemini API request timed out after {timeout_seconds}s.")
        return LLMServiceError(f"Gemini API request failed: {msg}")
    if isinstance(exc, TimeoutError) or "timeout" in str(exc).lower():
        return LLMTimeoutError(f"Gemini API request timed out after {timeout_seconds}s.")
    return LLMServiceError(f"Unexpected Gemini communication error: {exc}")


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
        self._http_client: httpx.Client | None = None
        self._lock = threading.Lock()

    def _get_http_client(self) -> httpx.Client:
        if self._http_client is None:
            with self._lock:
                if self._http_client is None:
                    self._http_client = httpx.Client(
                        timeout=self.timeout_seconds,
                        limits=httpx.Limits(max_keepalive_connections=10, max_connections=20),
                    )
        return self._http_client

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
        cfg = _build_gemini_config(model_name, system_instruction, temperature, max_output_tokens)
        t0 = time.perf_counter()

        response = None
        for attempt in range(2):
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=cfg,
                )
                break
            except Exception as exc:
                if attempt == 0 and _is_transient_gemini_error(exc):
                    logger.warning("Transient Gemini error on attempt 1, retrying: %s", exc)
                    time.sleep(0.4)
                    continue
                raise _translate_gemini_exception(exc, self.timeout_seconds) from exc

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

    def ocr_image_bytes(
        self,
        image_bytes: bytes,
        mime_type: str = "image/png",
        model_override: Optional[str] = None,
        custom_api_key: Optional[str] = None,
    ) -> str:
        """Transcribe legible text from a rendered PDF page image via Gemini Vision."""
        client = self._get_gemini_client(custom_api_key)
        chosen_model = (model_override or "").strip() or self.model_name
        cfg = _build_gemini_config(
            model_name=chosen_model,
            system_instruction="Transcribe all legible text in this document page verbatim as plain text.",
            temperature=0.0,
            max_output_tokens=1800,
        )
        part = types.Part.from_bytes(data=image_bytes, mime_type=mime_type)
        try:
            response = client.models.generate_content(
                model=chosen_model,
                contents=[part, "Extract all text on this page faithfully. If blank, return empty text."],
                config=cfg,
            )
            return (getattr(response, "text", None) or "").strip()
        except Exception as exc:
            logger.warning("Gemini Vision OCR skipped page due to error: %s", exc)
            return ""

    def _stream_gemini(
        self,
        system_instruction: str,
        prompt: str,
        model_name: str,
        custom_api_key: Optional[str],
        temperature: float,
        max_output_tokens: int,
    ) -> Iterator[Tuple[str, Optional[LLMGenerationResult]]]:
        client = self._get_gemini_client(custom_api_key)
        cfg = _build_gemini_config(model_name, system_instruction, temperature, max_output_tokens)
        t0 = time.perf_counter()
        parts: list[str] = []

        for attempt in range(2):
            try:
                for chunk in client.models.generate_content_stream(
                    model=model_name,
                    contents=prompt,
                    config=cfg,
                ):
                    piece = getattr(chunk, "text", None) or ""
                    if piece:
                        parts.append(piece)
                        yield piece, None
                break
            except Exception as exc:
                if attempt == 0 and not parts and _is_transient_gemini_error(exc):
                    logger.warning("Transient Gemini stream error on attempt 1, retrying: %s", exc)
                    time.sleep(0.4)
                    continue
                raise _translate_gemini_exception(exc, self.timeout_seconds) from exc

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        full_text = "".join(parts).strip()
        if not full_text:
            raise LLMServiceError("Gemini API returned an empty response.")

        yield "", LLMGenerationResult(
            text=full_text,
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
            resp = self._get_http_client().post(url, headers=headers, json=payload)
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
            resp = self._get_http_client().post(url, headers=headers, json=payload)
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
        max_output_tokens: int = 950,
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

    def _stream_openai_compatible(
        self,
        provider: str,
        system_instruction: str,
        prompt: str,
        model_name: str,
        api_key: str,
        base_url: Optional[str],
        temperature: float,
        max_output_tokens: int,
    ) -> Iterator[Tuple[str, Optional[LLMGenerationResult]]]:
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
            "stream": True,
        }

        t0 = time.perf_counter()
        parts: list[str] = []
        try:
            with self._get_http_client().stream("POST", url, headers=headers, json=payload) as resp:
                if resp.status_code >= 400:
                    err_text = resp.read().decode("utf-8", errors="replace")[:300]
                    try:
                        data = json.loads(err_text)
                        err_text = str(data.get("error", {}).get("message") or data.get("detail") or err_text)
                    except Exception:
                        pass
                    raise _map_http_status_error(provider.title(), resp.status_code, err_text)

                for line in resp.iter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    data_str = line[5:].strip()
                    if data_str == "[DONE]":
                        break
                    try:
                        chunk_json = json.loads(data_str)
                    except Exception:
                        continue
                    choices = chunk_json.get("choices") or []
                    if not choices:
                        continue
                    piece = choices[0].get("delta", {}).get("content") or ""
                    if piece:
                        parts.append(piece)
                        yield piece, None
        except httpx.TimeoutException as exc:
            raise LLMTimeoutError(f"{provider} request timed out after {self.timeout_seconds}s.") from exc
        except httpx.RequestError as exc:
            raise LLMServiceError(f"Failed to reach {provider} endpoint: {exc}") from exc

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        full_text = "".join(parts).strip()
        if not full_text:
            raise LLMServiceError(f"{provider} returned an empty response.")

        yield "", LLMGenerationResult(
            text=full_text,
            model=model_name,
            llm_time_ms=elapsed_ms,
            provider=provider,
        )

    def _stream_anthropic(
        self,
        system_instruction: str,
        prompt: str,
        model_name: str,
        api_key: str,
        temperature: float,
        max_output_tokens: int,
    ) -> Iterator[Tuple[str, Optional[LLMGenerationResult]]]:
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
            "stream": True,
        }

        t0 = time.perf_counter()
        parts: list[str] = []
        try:
            with self._get_http_client().stream("POST", url, headers=headers, json=payload) as resp:
                if resp.status_code >= 400:
                    err_text = resp.read().decode("utf-8", errors="replace")[:300]
                    try:
                        data = json.loads(err_text)
                        err_text = str(data.get("error", {}).get("message") or err_text)
                    except Exception:
                        pass
                    raise _map_http_status_error("Anthropic", resp.status_code, err_text)

                for line in resp.iter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    data_str = line[5:].strip()
                    try:
                        event = json.loads(data_str)
                    except Exception:
                        continue
                    if event.get("type") == "content_block_delta":
                        delta = event.get("delta") or {}
                        if delta.get("type") == "text_delta":
                            piece = delta.get("text") or ""
                            if piece:
                                parts.append(piece)
                                yield piece, None
        except httpx.TimeoutException as exc:
            raise LLMTimeoutError(f"Anthropic request timed out after {self.timeout_seconds}s.") from exc
        except httpx.RequestError as exc:
            raise LLMServiceError(f"Failed to reach Anthropic API: {exc}") from exc

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        full_text = "".join(parts).strip()
        if not full_text:
            raise LLMServiceError("Anthropic API returned an empty response.")

        yield "", LLMGenerationResult(
            text=full_text,
            model=model_name,
            llm_time_ms=elapsed_ms,
            provider="anthropic",
        )

    def stream_answer(
        self,
        system_instruction: str,
        prompt: str,
        temperature: float = 0.2,
        max_output_tokens: int = 950,
        provider: str = "gemini",
        model_override: Optional[str] = None,
        custom_api_key: Optional[str] = None,
        base_url: Optional[str] = None,
    ) -> Iterator[Tuple[str, Optional[LLMGenerationResult]]]:
        """Yield incremental text deltas followed by a final (\"\", LLMGenerationResult) tuple."""
        # If a subclass overrides generate_answer (e.g., test stubs) without overriding stream_answer, delegate cleanly.
        if (
            type(self).generate_answer is not GeminiLLMClient.generate_answer
            and type(self).stream_answer is GeminiLLMClient.stream_answer
        ):
            res = self.generate_answer(
                system_instruction=system_instruction,
                prompt=prompt,
                temperature=temperature,
                max_output_tokens=max_output_tokens,
                provider=provider,
                model_override=model_override,
                custom_api_key=custom_api_key,
                base_url=base_url,
            )
            if res.text:
                yield res.text, None
            yield "", res
            return

        chosen_provider = (provider or "gemini").strip().lower()
        if chosen_provider not in SUPPORTED_PROVIDERS:
            raise LLMServiceError(f"Unsupported LLM provider '{chosen_provider}'.")

        chosen_model = (model_override or "").strip() or self.model_name
        if chosen_provider == "gemini":
            yield from self._stream_gemini(
                system_instruction=system_instruction,
                prompt=prompt,
                model_name=chosen_model,
                custom_api_key=custom_api_key,
                temperature=temperature,
                max_output_tokens=max_output_tokens,
            )
            return

        if chosen_provider in ("openai", "openai_compatible"):
            yield from self._stream_openai_compatible(
                provider=chosen_provider,
                system_instruction=system_instruction,
                prompt=prompt,
                model_name=chosen_model,
                api_key=custom_api_key or "",
                base_url=base_url,
                temperature=temperature,
                max_output_tokens=max_output_tokens,
            )
            return

        yield from self._stream_anthropic(
            system_instruction=system_instruction,
            prompt=prompt,
            model_name=chosen_model,
            api_key=custom_api_key or "",
            temperature=temperature,
            max_output_tokens=max_output_tokens,
        )
