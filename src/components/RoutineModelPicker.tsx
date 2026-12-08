import React from "react";
import { Cpu, Scale, Zap } from "lucide-react";
import type { RoutineModelChoice, RoutineModelTier } from "../lib/routineModel";

export interface RoutineModelPickerProps {
  choices: RoutineModelChoice[];
  selectedTier: RoutineModelTier | "custom";
  botLiveModel?: string | null;
  disabled?: boolean;
  onSelect: (choice: RoutineModelChoice) => void;
}

export const RoutineModelPicker: React.FC<RoutineModelPickerProps> = ({
  choices,
  selectedTier,
  botLiveModel,
  disabled,
  onSelect,
}) => {
  return (
    <div className="routine-model-picker" role="radiogroup" aria-label="Modell für diese Routine">
      {choices.map((c) => {
        const active = selectedTier === c.tier;
        const Icon = c.tier === "fast" ? Zap : c.tier === "balanced" ? Scale : Cpu;
        const modelHint =
          c.tier === "bot"
            ? botLiveModel
              ? `Live: ${botLiveModel}`
              : "Bot-Standard"
            : c.model || "";
        return (
          <button
            key={c.tier}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            className={`routine-model-option${active ? " selected" : ""}`}
            onClick={() => onSelect(c)}
          >
            <span className="routine-model-option-icon" aria-hidden="true">
              <Icon size={15} />
            </span>
            <span className="routine-model-option-body">
              <span className="routine-model-option-head">
                <span className="routine-model-option-title">{c.title}</span>
                {modelHint && <span className="routine-model-option-code">{modelHint}</span>}
              </span>
              <span className="routine-model-option-sub">{c.subtitle}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
};
