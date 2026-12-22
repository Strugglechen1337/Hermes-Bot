import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ComposerTextarea } from "../components/ComposerTextarea";
import { useComposerText } from "./composerText";

afterEach(cleanup);

it("redraws only the field while typing, and the chat when it turns empty or filled", () => {
  let chatRenders = 0;
  let setInput: ReturnType<typeof useComposerText>["setInput"] = () => undefined;
  function Chat() {
    chatRenders++;
    const text = useComposerText(() => "");
    setInput = text.setInput;
    return (
      <>
        <ComposerTextarea composer={text.composer} aria-label="Nachricht" />
        <button disabled={!text.hasText}>Senden</button>
      </>
    );
  }
  render(<Chat />);
  const field = screen.getByLabelText<HTMLTextAreaElement>("Nachricht");
  const button = screen.getByRole<HTMLButtonElement>("button");
  expect(button.disabled).toBe(true);
  for (const value of ["H", "Ha", "Hal", "Hallo"]) fireEvent.change(field, { target: { value } });
  expect(field.value).toBe("Hallo");
  expect(button.disabled).toBe(false);
  expect(chatRenders).toBe(2);
  act(() => setInput((cur) => `${cur} Welt`));
  expect(field.value).toBe("Hallo Welt");
  act(() => setInput(""));
  expect(field.value).toBe("");
  expect(button.disabled).toBe(true);
  expect(chatRenders).toBe(3);
});
